import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Brain } from './claude.ts'
import { Db } from './db.ts'
import { find } from './finder.ts'
import { plan, shareOf } from './plan.ts'
import type { Course, CourseCard, CourseInfo, Found, Item, Level, Search, Week } from './types.ts'

export interface Settings { theme: 'system' | 'light' | 'dark'; hours: number }
const SETTINGS: Settings = { theme: 'system', hours: 6 }
export type Event = { kind: 'search'; id: number } | { kind: 'courses' } | { kind: 'building'; search: number; option: number; weeks: number }
export interface Want { hours: number; weeks: number; starts: string }
export interface Due { item: Item; course: string; courseId: number; links: { title: string; url: string }[] }
const DATE = /^\d{4}-\d\d-\d\d$/
const local = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const shift = (iso: string, days: number) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10) }
const apart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

export class Core {
  db: Db
  private jobs = new Map<string, AbortController>()
  readonly backups: string
  constructor(public dir: string, private brain: (spent: (dollars: number) => void) => Brain, private tell: (e: Event) => void, private now: () => number = Date.now) {
    this.backups = join(dir, 'backups')
    mkdirSync(this.backups, { recursive: true, mode: 0o700 })
    this.db = new Db(join(dir, 'professor.db'))
    this.db.run(`update searches set state='failed', error='Professor was closed before this search finished.' where state='running'`)
  }
  settings(): Settings { return { ...SETTINGS, ...Object.fromEntries(this.db.all('select * from settings').filter(r => r.key in SETTINGS).map(r => [r.key, JSON.parse(r.value)])) } }
  backup() {
    const last = readdirSync(this.backups).filter(f => f.endsWith('.db')).sort().reverse()
    if (last[0] && this.now() - statSync(join(this.backups, last[0])).mtimeMs < 20 * 3600000) return
    const to = join(this.backups, `Professor ${local(this.now())}.db`)
    if (!existsSync(to)) this.db.sql.prepare('vacuum into ?').run(to)
    for (const f of last.slice(29)) rmSync(join(this.backups, f), { force: true })
  }
  stop() { for (const j of this.jobs.values()) j.abort() }
  close() { this.stop(); this.jobs.clear(); this.db.close() }

  private toSearch(r: any): Search { return { ...r, stages: JSON.parse(r.stages), found: r.found ? JSON.parse(r.found) : null } }
  private search(id: number): Search { const r = this.db.get('select * from searches where id=?', id); if (!r) throw new Error('That search no longer exists.'); return this.toSearch(r) }
  private spend(what: string, dollars: number) { this.db.run('insert into spend(what, dollars, at) values(?,?,?)', what, dollars, this.now()) }

  private startSearch(subject: string, level: Level): number {
    subject = subject.replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!subject) throw new Error('Type a subject first.')
    let dollars = 0
    const brain = this.brain(d => { dollars += d; if (this.jobs.has(key)) { this.db.run('update searches set dollars=? where id=?', dollars, id); this.spend('Finding courses', d) } })
    const id = this.db.run(`insert into searches(subject, level, state, made) values(?,?,'running',?)`, subject, level, this.now()), key = `search:${id}`
    const stages: string[] = [], c = new AbortController()
    this.jobs.set(key, c)
    const live = () => this.jobs.get(key) === c && !!this.db.get('select 1 x from searches where id=?', id)
    find(brain, subject, level, s => { if (!live()) return; stages.push(s); this.db.run('update searches set stages=? where id=?', JSON.stringify(stages.slice(-60)), id); this.tell({ kind: 'search', id }) }, c.signal)
      .then(f => { if (live()) this.db.run(`update searches set state='done', found=? where id=?`, JSON.stringify(f), id) }, e => { if (live()) this.db.run(`update searches set state='failed', error=? where id=?`, c.signal.aborted ? 'Stopped.' : e.message, id) })
      .finally(() => { if (this.jobs.get(key) === c) { this.jobs.delete(key); this.tell({ kind: 'search', id }) } })
    return id
  }

  private async enroll(searchId: number, option: number, want: Want): Promise<number> {
    const s = this.search(searchId), o = s.found?.options[option]
    if (!o || !s.found) throw new Error('That course is no longer in the search.')
    if (!DATE.test(want.starts) || Number.isNaN(Date.parse(want.starts))) throw new Error('Choose a start date.')
    const hours = Math.min(40, Math.max(1, Math.round(want.hours) || 6)), key = `build:${searchId}:${option}`
    if (this.jobs.has(key)) throw new Error('That course is already being set up.')
    const c = new AbortController()
    this.jobs.set(key, c)
    try {
      const p = await plan(this.brain(d => { if (this.jobs.has(key)) this.spend('Building a syllabus', d) }), o, { hours, weeks: Math.min(40, Math.max(0, Math.round(want.weeks) || 0)), level: s.level, starts: want.starts }, n => this.tell({ kind: 'building', search: searchId, option, weeks: Math.round(n / 1500) }), c.signal)
      if (c.signal.aborted) throw new Error('Stopped.')
      const { materials, outline: _, ...rest } = o, used = new Set(p.weeks.flatMap(w => w.items.flatMap(i => [...i.refs, ...i.keys])))
      const info: CourseInfo = { subject: s.found.subject, option: rest, before: s.found.before }
      const id = this.db.tx(() => {
        const id = this.db.run('insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values(?,?,?,?,?,?,?,?,?,?)', o.title, JSON.stringify(info), JSON.stringify(p.groups), p.weighed, p.note, want.starts, hours,
          JSON.stringify(p.weeks.map(({ items: _, ...w }) => w)), JSON.stringify(Object.fromEntries(materials.filter(m => used.has(m.id)).map(m => [m.id, m]))), this.now())
        let n = 0
        for (const w of p.weeks) for (const i of w.items) this.db.run('insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due) values(?,?,?,?,?,?,?,?,?,?,?)', id, w.n, n++, i.kind, i.title, JSON.stringify(i.refs), JSON.stringify(i.keys), i.group, i.minutes, +i.made, i.due)
        return id
      })
      this.tell({ kind: 'courses' })
      return id
    } finally { this.jobs.delete(key) }
  }

  private item(r: any): Item { return { id: r.id, week: r.week, kind: r.kind, title: r.title, refs: JSON.parse(r.refs), keys: JSON.parse(r.keys), group: r.grp, minutes: r.minutes, made: !!r.made, due: r.due, done: r.done } }
  private items(course: number): Item[] { return this.db.all('select * from items where course_id=? order by week, position', course).map(r => this.item(r)) }
  private course(id: number): Course {
    const r = this.db.get('select * from courses where id=? and trashed=0', id)
    if (!r) throw new Error('That course no longer exists.')
    const items = this.items(id)
    return { id, title: r.title, info: JSON.parse(r.info), starts: r.starts, hours: r.hours, groups: JSON.parse(r.groups), weighed: r.weighed, note: r.note, made: r.made, materials: JSON.parse(r.materials), share: shareOf(items), weeks: (JSON.parse(r.weeks) as Week[]).map(w => ({ ...w, items: items.filter(i => i.week === w.n) })) }
  }
  private courses(): CourseCard[] {
    const today = local(this.now())
    return this.db.all('select id, title, info, starts, weeks from courses where trashed=0 order by made desc').map(r => {
      const items = this.items(r.id), weeks: Week[] = JSON.parse(r.weeks), n = weeks.filter(w => w.starts <= today).length
      return { id: r.id, title: r.title, school: JSON.parse(r.info).option.school, weeks: weeks.length, week: n, done: items.filter(i => i.done).length, total: items.length, next: items.find(i => !i.done)?.title ?? '', share: shareOf(items) }
    })
  }
  private today(): { late: Due[]; week: Due[]; ahead: { title: string; id: number; starts: string }[] } {
    const now = local(this.now()), late: Due[] = [], week: Due[] = [], ahead: { title: string; id: number; starts: string }[] = []
    for (const { id } of this.db.all('select id from courses where trashed=0 order by made')) {
      const c = this.course(id)
      if (c.starts > now) { ahead.push({ title: c.title, id, starts: c.starts }); continue }
      for (const w of c.weeks) for (const item of w.items) if (!item.done && w.starts <= now) (item.due < now ? late : week).push({ item, course: c.title, courseId: id, links: item.refs.map(x => c.materials[x]).filter(Boolean).map(m => ({ title: m.title, url: m.url })) })
    }
    return { late, week, ahead }
  }
  private move(id: number, starts: string) {
    if (!DATE.test(starts) || Number.isNaN(Date.parse(starts))) throw new Error('Choose a date.')
    const c = this.course(id), first = c.weeks.find(w => w.items.some(i => !i.done))
    if (!first) return
    const by = apart(first.starts, starts)
    this.db.tx(() => {
      this.db.run('update courses set weeks=?, starts=? where id=?', JSON.stringify(c.weeks.map(({ items: _, ...w }) => w.n >= first.n ? { ...w, starts: shift(w.starts, by) } : w)), first.n === 1 ? starts : c.starts, id)
      for (const w of c.weeks) if (w.n >= first.n) for (const i of w.items) this.db.run('update items set due=? where id=?', shift(i.due, by), i.id)
    })
  }

  api = {
    settings: () => this.settings(),
    setSettings: (s: Partial<Settings>) => { for (const [k, v] of Object.entries(s)) if (k in SETTINGS) this.db.run('insert or replace into settings(key, value) values(?,?)', k, JSON.stringify(v)) },
    searches: () => this.db.all('select * from searches order by id desc limit 30').map(r => { const { found, ...s } = this.toSearch(r); return { ...s, options: found?.options.length ?? 0, verdict: found?.verdict ?? '' } }),
    search: (id: number) => this.search(id),
    find: (subject: string, level: Level) => this.startSearch(subject, level),
    stopFind: (id: number) => { this.jobs.get(`search:${id}`)?.abort() },
    forget: (id: number) => { this.jobs.get(`search:${id}`)?.abort(); this.db.run('delete from searches where id=?', id) },
    enroll: (searchId: number, option: number, want: Want) => this.enroll(searchId, option, want),
    stopEnroll: (searchId: number, option: number) => { this.jobs.get(`build:${searchId}:${option}`)?.abort() },
    courses: () => this.courses(),
    course: (id: number) => this.course(id),
    today: () => this.today(),
    check: (id: number, on: boolean) => { this.db.run('update items set done=? where id=?', on ? this.now() : 0, id) },
    move: (id: number, starts: string) => this.move(id, starts),
    drop: (id: number, on: boolean) => { this.db.run('update courses set trashed=? where id=?', on ? this.now() : 0, id) },
    spent: () => ({ total: this.db.get('select coalesce(sum(dollars),0) d from spend')!.d as number, month: this.db.get('select coalesce(sum(dollars),0) d from spend where at>=?', new Date(new Date(this.now()).getFullYear(), new Date(this.now()).getMonth(), 1).getTime())!.d as number }),
  }
}
export type Api = { [K in keyof Core['api']]: (...a: Parameters<Core['api'][K]>) => Promise<Awaited<ReturnType<Core['api'][K]>>> }
export type { Found }
