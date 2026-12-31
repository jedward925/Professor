import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { atlas, weak } from './atlas.ts'
import { Books, lookUp, thumb } from './books.ts'
import type { Brain, Meter, Part } from './claude.ts'
import { copyNotes } from './copies.ts'
import { Db } from './db.ts'
import { Desk, type FactInput } from './desk.ts'
import { supplements, type Find } from './extras.ts'
import { find } from './finder.ts'
import { compose, grade } from './grade.ts'
import { Adviser } from './ideas.ts'
import { get, mainOf, text } from './net.ts'
import { open } from './open.ts'
import { Pages } from './pages.ts'
import { plan, shareOf } from './plan.ts'
import { seek } from './seek.ts'
import { SHELVES, shelfOf, named } from './shelves.ts'
import { Works, type Tools } from './work.ts'
import type { BookHit, BookInput, Resume, Shelved, Thought, Course, Extra, CourseCard, CourseInfo, Found, Graded, Item, Lesson, Level, Mark, Material, Rating, Search, Week } from './types.ts'

export interface Settings { theme: 'system' | 'light' | 'dark'; hours: number; newPerDay: number; ai: 'claude' | 'local'; limit: number; known: string[]; remind: boolean; remindAt: string; reminded: string; recall: boolean; capture: boolean; copies: string; copied: number }
const SETTINGS: Settings = { theme: 'system', hours: 6, newPerDay: 20, ai: 'claude', limit: 10, known: [], remind: true, remindAt: '18:00', reminded: '', recall: true, capture: true, copies: '', copied: 0 }
export type Event = { kind: 'work'; item: number } | { kind: 'model'; percent: number } | { kind: 'cards' } | { kind: 'books' } | { kind: 'pages' } | { kind: 'ideas' } | { kind: 'thoughts' } | { kind: 'search'; id: number } | { kind: 'courses' } | { kind: 'building'; search: number; option: number; weeks: number }
export interface Want { hours: number; weeks: number; starts: string }
export interface Due { item: Item; course: string; courseId: number }
const DATE = /^\d{4}-\d\d-\d\d$/
const local = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const shift = (iso: string, days: number) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10) }
const apart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

export class Core {
  db: Db
  desk: Desk
  works: Works
  books: Books
  pages: Pages
  adviser: Adviser
  readonly files: string
  readonly pics: string
  private rung = new Set<number>()
  private stages = new Map<number, string>()
  private shut = false
  private jobs = new Map<string, AbortController>()
  private open = new Set<{ worst: number; far: () => number; record: (dollars: number) => void }>()
  readonly backups: string
  constructor(public dir: string, private brain: (meter: Meter) => Brain, private tell: (e: Event) => void, private tools: Tools, private now: () => number = Date.now) {
    this.backups = join(dir, 'backups')
    mkdirSync(this.backups, { recursive: true, mode: 0o700 })
    this.files = join(dir, 'files')
    mkdirSync(this.files, { recursive: true, mode: 0o700 })
    this.pics = join(dir, 'pics')
    mkdirSync(this.pics, { recursive: true, mode: 0o700 })
    this.db = new Db(join(dir, 'professor.db'))
    this.desk = new Desk(this.db, now, () => this.settings().newPerDay)
    this.works = new Works(this.db, join(dir, 'work'), now, tools)
    this.books = new Books(this.db, this.files, now)
    this.pages = new Pages(this.db, now)
    this.adviser = new Adviser(this.db, now)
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
  close() { this.shut = true; this.stop(); this.jobs.clear(); for (const o of this.open) o.record(o.far()); this.open.clear(); this.db.close() }

  private toSearch(r: any): Search { return { ...r, stages: JSON.parse(r.stages), found: r.found ? JSON.parse(r.found) : null } }
  private search(id: number): Search { const r = this.db.get('select * from searches where id=?', id); if (!r) throw new Error('That search no longer exists.'); return this.toSearch(r) }
  private spend(what: string, dollars: number) { this.db.run('insert into spend(what, dollars, at) values(?,?,?)', what, dollars, this.now()) }

  private month(): number { const d = new Date(this.now()); return this.db.get('select coalesce(sum(dollars),0) d from spend where at>=?', new Date(d.getFullYear(), d.getMonth(), 1).getTime())!.d as number }
  private meter(what: string, also?: (dollars: number) => void): Meter {
    return {
      room: () => this.settings().limit - this.month() - [...this.open].reduce((n, o) => n + o.worst, 0),
      start: (worst, far) => { const o = { worst, far, record: (d: number) => { if (d > 0) { this.spend(what, d); also?.(d) } } }; this.open.add(o); return d => { if (this.open.delete(o)) o.record(d) } },
    }
  }
  private knows(): string[] {
    return [...new Set([...this.db.all('select id, title, info from courses where trashed=0').filter(c => this.finished(c.id)).flatMap(c => [c.title, JSON.parse(c.info).subject ?? '']), ...this.settings().known, ...this.db.all(`select title, author from books where trashed=0 and state='read' order by made desc limit 40`).map(b => `The book ${b.title}${b.author ? ` by ${b.author}` : ''}`)].map(t => String(t).replace(/\s+/g, ' ').trim()).filter(Boolean))]
  }
  private finished(course: number): string { const r = this.db.get('select count(*) n, sum(done=0) unfinished, max(done) at from items where course_id=? and extra=0', course)!; return r.n && !r.unfinished ? local(r.at) : '' }
  private unmet(before: { topic: string }[]): string[] {
    const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), known = new Set(this.settings().known.map(plain))
    for (const c of this.db.all('select c.title, c.info from courses c where c.trashed=0 and exists(select 1 from items where course_id=c.id and extra=0) and not exists(select 1 from items where course_id=c.id and extra=0 and done=0)')) { known.add(plain(c.title)); known.add(plain(JSON.parse(c.info).subject ?? '')) }
    return before.map(b => b.topic).filter(t => !known.has(plain(t)))
  }

  private startSearch(subject: string, level: Level): number {
    subject = subject.replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!subject) throw new Error('Type a subject first.')
    let dollars = 0
    const brain = this.brain(this.meter('Finding courses', d => { dollars += d; this.db.run('update searches set dollars=? where id=?', dollars, id) }))
    const id = this.db.run(`insert into searches(subject, level, state, made) values(?,?,'running',?)`, subject, level, this.now()), key = `search:${id}`
    const stages: string[] = [], c = new AbortController()
    this.jobs.set(key, c)
    const live = () => this.jobs.get(key) === c && !!this.db.get('select 1 x from searches where id=?', id)
    find(brain, subject, level, s => { if (!live()) return; stages.push(s); this.db.run('update searches set stages=? where id=?', JSON.stringify(stages.slice(-60)), id); this.tell({ kind: 'search', id }) }, c.signal, this.knows())
      .then(f => { if (!live()) return; const got = f.before.filter(b => b.covered).map(b => b.topic); if (got.length) this.api.setSettings({ known: [...new Set([...this.settings().known, ...got])] }); this.db.run(`update searches set state='done', found=? where id=?`, JSON.stringify(f), id) }, e => { if (live()) this.db.run(`update searches set state='failed', error=? where id=?`, c.signal.aborted ? 'Stopped.' : e.message, id) })
      .finally(() => { if (this.jobs.get(key) === c) { this.jobs.delete(key); this.tell({ kind: 'search', id }) } })
    return id
  }

  private async enroll(searchId: number, option: number, want: Want): Promise<number> {
    const s = this.search(searchId), o = s.found?.options[option]
    if (!o || !s.found) throw new Error('That course is no longer in the search.')
    const unmet = this.unmet(s.found.before)
    if (unmet.length) throw new Error(`Learn these first: ${unmet.join(', ')}. Nothing was spent on setting up this course.`)
    if (!DATE.test(want.starts) || Number.isNaN(Date.parse(want.starts))) throw new Error('Choose a start date.')
    const hours = Math.min(40, Math.max(1, Math.round(want.hours) || 6)), key = `build:${searchId}:${option}`
    if (this.jobs.has(key)) throw new Error('That course is already being set up.')
    const c = new AbortController()
    this.jobs.set(key, c)
    try {
      const p = await plan(this.brain(this.meter('Building a syllabus')), o, { hours, weeks: Math.min(40, Math.max(0, Math.round(want.weeks) || 0)), level: s.level, starts: want.starts }, n => this.tell({ kind: 'building', search: searchId, option, weeks: Math.round(n / 1500) }), c.signal)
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
      this.shelve(id).catch(() => {})
      return id
    } finally { this.jobs.delete(key) }
  }

  private item(r: any): Item { return { id: r.id, week: r.week, kind: r.kind, title: r.title, refs: JSON.parse(r.refs), keys: JSON.parse(r.keys), group: r.grp, minutes: r.minutes, made: !!r.made, due: r.due, done: r.done, extra: r.extra > 0 } }
  private items(course: number, all = false): Item[] { return this.db.all(`select * from items where course_id=?${all ? '' : ' and extra=0'} order by week, position`, course).map(r => this.item(r)) }
  private course(id: number): Course {
    const r = this.db.get('select * from courses where id=? and trashed=0', id)
    if (!r) throw new Error('That course no longer exists.')
    const items = this.items(id), extras = this.extras(id, JSON.parse(r.materials)), busy = this.jobs.has(`extras:${id}`)
    return { id, extras, extra: { busy, stage: busy ? this.stages.get(id) ?? '' : '', error: busy ? '' : this.db.get('select error from extras where course_id=?', id)?.error ?? '', bare: [...new Set(items.map(i => i.week))].filter(n => !extras[n]).sort((a, b) => a - b) }, title: r.title, shelf: r.shelf, finished: this.finished(id), cards: this.db.get('select count(*) n from facts where course_id=? and trashed=0', id)!.n, rough: this.db.get(`select count(*) n from notes where course_id=? and text<>''`, id)!.n, info: JSON.parse(r.info), starts: r.starts, hours: r.hours, groups: JSON.parse(r.groups), weighed: r.weighed, note: r.note, made: r.made, materials: JSON.parse(r.materials), share: shareOf(items), standing: this.works.standing(id, JSON.parse(r.groups)), scores: this.works.scores(id), weeks: (JSON.parse(r.weeks) as Week[]).map(w => ({ ...w, items: items.filter(i => i.week === w.n) })) }
  }
  private extras(course: number, materials: Record<string, Material>): Record<number, Extra[]> {
    const out: Record<number, Extra[]> = {}
    for (const r of this.db.all('select * from items where course_id=? and extra=1 order by week, position', course)) { const l = out[r.week] ??= [], m = materials[JSON.parse(r.refs)[0]]; if (l.length < 2 && m) l.push({ id: r.id, kind: r.kind, title: r.title, by: m.by ?? '', why: m.why ?? '', minutes: r.minutes, done: r.done }) }
    return out
  }
  private addExtras(course: number, found: Find[]) {
    this.db.tx(() => {
      const r = this.db.get('select materials from courses where id=?', course)
      if (!r) return
      const all: Record<string, Material> = JSON.parse(r.materials)
      let n = Math.max(0, ...Object.keys(all).filter(k => /^s\d+$/.test(k)).map(k => +k.slice(1))), at = this.db.get('select coalesce(max(position),0) p from items where course_id=?', course)!.p as number
      for (const f of found) {
        const id = `s${++n}`
        all[id] = { id, kind: f.kind === 'watch' ? 'video' : 'reading', title: f.title, url: f.url, source: -1, keyed: false, by: f.by, why: f.why }
        this.db.run(`insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due, extra) values(?,?,?,?,?,?,'[]','',?,0,'',1)`, course, f.week, ++at, f.kind, f.title, JSON.stringify([id]), f.minutes)
      }
      this.db.run('update courses set materials=? where id=?', JSON.stringify(all), course)
    })
  }
  private supplement(id: number) {
    const c = this.course(id), weeks = c.weeks.filter(w => c.extra.bare.includes(w.n)), tell = () => this.tell({ kind: 'courses' })
    if (!weeks.length) throw new Error('Every week already has a supplement.')
    if (c.extra.busy) return
    const brain = this.brain(this.meter('Finding supplements')), mark = (error: string) => { this.db.run('insert or replace into extras(course_id, error, at) values(?,?,?)', id, error.slice(0, 300), this.now()) }
    this.stages.delete(id)
    this.task(`extras:${id}`, tell, async signal => {
      const found = await supplements(brain, { course: c.title, subject: c.info.subject, level: c.info.option.level, weeks: weeks.map(w => ({ n: w.n, title: w.title, aim: w.aim, lessons: w.items.filter(i => i.kind === 'watch' || i.kind === 'read').map(i => i.title).slice(0, 8) })), taken: Object.values(c.materials).sort((a, b) => a.source - b.source).map(m => ({ title: m.title, url: m.url })) }, s => { if (signal.aborted || this.shut) return; this.stages.set(id, s); tell() }, signal)
      if (signal.aborted) return
      this.addExtras(id, found)
      mark(found.length ? '' : 'Nothing found fit these weeks well enough to suggest.')
    }, mark)
  }
  private courses(): CourseCard[] {
    const today = local(this.now())
    return this.db.all('select id, title, info, starts, weeks, shelf, groups from courses where trashed=0 order by made desc').map(r => {
      const items = this.items(r.id), weeks: Week[] = JSON.parse(r.weeks), n = weeks.filter(w => w.starts <= today).length
      return { id: r.id, title: r.title, shelf: r.shelf, finished: this.finished(r.id), score: this.works.standing(r.id, JSON.parse(r.groups)).score, cards: this.db.get('select count(*) n from facts where course_id=? and trashed=0', r.id)!.n, school: JSON.parse(r.info).option.school, weeks: weeks.length, week: n, done: items.filter(i => i.done).length, total: items.length, next: items.find(i => !i.done)?.title ?? '', nextId: items.find(i => !i.done)?.id ?? 0, starts: r.starts, share: shareOf(items) }
    })
  }
  private today(): { late: Due[]; week: Due[]; ahead: { title: string; id: number; starts: string }[] } {
    const now = local(this.now()), late: Due[] = [], week: Due[] = [], ahead: { title: string; id: number; starts: string }[] = []
    for (const { id } of this.db.all('select id from courses where trashed=0 order by made')) {
      const c = this.course(id)
      if (c.starts > now) { ahead.push({ title: c.title, id, starts: c.starts }); continue }
      for (const w of c.weeks) for (const item of w.items) if (!item.done && w.starts <= now) (item.due < now ? late : week).push({ item, course: c.title, courseId: id })
    }
    return { late, week, ahead }
  }
  private lesson(id: number): Lesson {
    const r = this.db.get('select i.*, c.title course, c.materials, c.weeks from items i join courses c on c.id=i.course_id where i.id=? and c.trashed=0', id)
    if (!r) throw new Error('That lesson no longer exists.')
    const item = this.item(r), all: Record<string, Material> = JSON.parse(r.materials), parts = item.refs.map(x => all[x]).filter(Boolean), keys = item.keys.map(x => all[x]).filter(k => k && !parts.some(p => p.url === k.url))
    const order = this.db.all('select id from items where course_id=? and extra=0 order by week, position', r.course_id).map(x => x.id as number), at = order.indexOf(id)
    const work = this.works.get(id), paper = this.works.paper(id), named = (work?.result?.review ?? []).map(n => this.db.get('select id, title from items where id=?', n)).filter(Boolean) as { id: number; title: string }[]
    return { work, paper: paper && !item.done ? { ...paper, questions: paper.questions.map(q => ({ ...q, answer: '' })) } : paper, busy: this.jobs.has(`grade:${id}`) ? 'grading' : this.jobs.has(`write:${id}`) ? 'writing' : '', lessons: named, item, course: r.course, courseId: r.course_id, aim: (JSON.parse(r.weeks) as Week[]).find(w => w.n === item.week)?.aim ?? '', parts, keys: item.done ? keys : [], held: item.done ? 0 : keys.length || +!!paper, inside: item.keys.some(x => all[x] && parts.some(p => p.url === all[x].url)), before: order[at - 1] ?? 0, after: at < 0 ? 0 : order[at + 1] ?? 0, note: this.desk.note(id) }
  }
  reminder(): { title: string; body: string } | null {
    const s = this.settings(), now = new Date(this.now()), day = local(this.now()), clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    if (!s.remind || s.reminded === day || clock < s.remindAt) return null
    this.api.setSettings({ reminded: day })
    return this.nudge()
  }
  nudge(): { title: string; body: string } | null {
    const t = this.today(), c = this.desk.counts(), cards = c.fresh + c.learning + c.review, n = t.late.length + t.week.length, some = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`
    if (!n && !cards) return null
    const next = [...t.late, ...t.week].slice(0, 2).map(d => d.item.title).join(', ')
    return { title: n ? t.late.length ? `${some(t.late.length, 'thing')} to catch up on` : `${some(n, 'thing')} left this week` : `${some(cards, 'card')} to review`, body: [n ? `Next: ${next}.` : '', n && cards ? `${some(cards, 'card')} to review.` : ''].filter(Boolean).join(' ') || 'A few minutes is enough.' }
  }
  private async read(m: Material, short?: number): Promise<Part | null> {
    try {
      const o = await open(this.files, m.url)
      if (o.kind === 'pdf') return await this.works.part(join(this.files, o.file), m.title, short)
      if (o.kind === 'video') return null
      const p = await get(o.url), t = p.state === 'open' ? text(mainOf(p.html)) : ''
      return t.length > 80 ? { kind: 'text', title: m.title, text: t.slice(0, short ?? 200_000) } : null
    } catch { return null }
  }
  private job(key: string, item: number, run: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (this.jobs.has(key)) throw new Error('This is already under way.')
    const c = new AbortController(), live = () => this.jobs.get(key) === c
    this.jobs.set(key, c)
    this.tell({ kind: 'work', item })
    return run(c.signal).catch(e => { if (live() && !c.signal.aborted) throw e }).finally(() => { if (live()) { this.jobs.delete(key); this.tell({ kind: 'work', item }) } })
  }
  private suggest(id: number) {
    const key = `grade:${id}`, r = this.db.get('select course_id from items where id=?', id), w = this.works.get(id)
    if (!r || !w || w.state !== 'in') throw new Error('Turn in the work first.')
    const c = this.course(r.course_id), item = c.weeks.flatMap(x => x.items).find(i => i.id === id)!, paper = this.works.paper(id), week = c.weeks.find(x => x.n === item.week)!
    this.job(key, id, async signal => {
      try {
        const mats = (ids: string[]) => ids.map(x => c.materials[x]).filter(Boolean), urls = new Set(mats(item.keys).map(m => m.url)), notes: string[] = []
        const [task, solved, handed] = await Promise.all([Promise.all(mats(item.refs).filter(m => !urls.has(m.url)).map(m => this.read(m))), Promise.all(mats(item.keys).map(m => this.read(m))), this.works.handed(w)])
        const own = (get: (q: { text: string; points: number; answer: string }) => string): Part[] => paper ? [{ kind: 'text', title: '', text: paper.questions.map((q, i) => `${i + 1}. ${get(q)}`).join('\n\n') }] : []
        const found = solved.filter(p => p !== null)
        if (found.length < solved.length) notes.push('Some of the official answers could not be opened.')
        if (mats(item.refs).some(m => urls.has(m.url))) notes.push('The questions and the official answers are in the same file, given under the official answers.')
        if (signal.aborted) return
        const out = await grade(this.brain(this.meter('Grading')), { item, course: c.title, aim: week.aim, lessons: c.weeks.filter(x => x.n <= item.week).flatMap(x => x.items).filter(i => i.kind === 'watch' || i.kind === 'read').slice(-60).map(i => ({ id: i.id, title: i.title })), task: paper ? own(q => `(${q.points} points) ${q.text}`) : task.filter(p => p !== null), key: paper ? own(q => q.answer) : found, work: handed.parts, written: !!paper, notes: [...notes, ...handed.notes] }, () => {}, signal)
        if (!signal.aborted) this.works.suggest(id, out)
      } catch (e) { if (!signal.aborted) this.works.failed(id, e instanceof Error ? e.message : String(e)) }
    })
  }
  private async write(id: number) {
    const r = this.db.get('select course_id from items where id=?', id)
    if (!r) throw new Error('That lesson no longer exists.')
    const c = this.course(r.course_id), item = c.weeks.flatMap(x => x.items).find(i => i.id === id)!, week = c.weeks.find(x => x.n === item.week)!, key = `write:${id}`
    if (!item.made) throw new Error('A real assignment already exists for this one.')
    if (this.works.get(id)?.began || item.done) throw new Error('This assignment is already started.')
    const tests = c.weeks.filter(x => x.n < item.week && x.items.some(i => i.kind === 'exam')).at(-1)?.n ?? 0
    const pool = (item.kind === 'exam' || item.kind === 'project' ? c.weeks.filter(x => x.n > tests && x.n <= item.week) : [week]).flatMap(x => x.items).filter(i => i.id !== id && !i.made)
    await this.job(key, id, async signal => {
      const wide = pool.length > 8, from = pool.filter(i => wide ? i.kind === 'homework' : i.kind === 'read' || i.kind === 'homework').flatMap(i => i.refs).map(x => c.materials[x]).filter(m => m && m.kind !== 'video').slice(0, 6)
      const reading = (await Promise.all(from.map(m => this.read(m, 40_000)))).filter(p => p !== null).map((p): Part => p.kind === 'pdf' && p.text ? { kind: 'text', title: p.title, text: p.text } : p)
      if (signal.aborted) return
      const paper = await compose(this.brain(this.meter('Writing an assignment')), { item, course: c.title, level: c.info.option.level || 'not stated', week: week.title, aim: week.aim, titles: pool.map(i => i.title).slice(0, 80), reading }, () => {}, signal)
      if (!signal.aborted) this.works.savePaper(id, paper)
    })
  }
  private recent(): Graded[] { return this.db.all(`select w.item_id, w.points, w.out_of, i.title, c.title course, c.id from works w join items i on i.id=w.item_id join courses c on c.id=i.course_id where w.state='graded' and w.out_of>0 and c.trashed=0 order by w.sent desc limit 5`).map(r => ({ itemId: r.item_id, title: r.title, course: r.course, courseId: r.id, percent: Math.round(r.points / r.out_of * 100) })) }
  private addBook(b: BookHit | BookInput, state: Shelved = 'read'): { id: number; fresh: boolean } {
    const r = this.books.add(b, state)
    if (r.fresh) this.catalog(r.id, 'cover' in b ? b.cover : 0, false, state !== 'want')
    return r
  }
  private catalog(id: number, cover: number, asked: boolean, sort = true) {
    const key = `book:${id}`
    if (this.jobs.has(key)) return
    let brain: Brain | null = null
    if (sort) try { brain = this.brain(this.meter('Cataloging a book')) } catch (e) { if (asked) throw e }
    const c = new AbortController(), live = () => this.jobs.get(key) === c && !c.signal.aborted
    this.jobs.set(key, c)
    this.tell({ kind: 'books' })
    ;(async () => {
      if (!asked) { await this.books.fill(id, cover, () => !this.shut); if (!this.shut) this.tell({ kind: 'books' }) }
      if (brain && live()) await this.books.sort(brain, id, c.signal)
    })().catch(e => { if (live()) this.books.failed(id, e instanceof Error ? e.message : String(e)) }).finally(() => { if (this.jobs.get(key) === c) { this.jobs.delete(key); this.tell({ kind: 'books' }) } })
  }
  private async shelve(id: number) {
    const r = this.db.get('select title, info from courses where id=?', id), subject = String(JSON.parse(r?.info ?? '{}').subject || r?.title || '').replace(/["\s]+/g, ' ').trim()
    if (!subject) return
    const known = named(subject) ?? named(r?.title ?? '')
    if (known) { this.db.run(`update courses set shelf=? where id=? and shelf=''`, known, id); return this.tell({ kind: 'courses' }) }
    for (const q of [`subject:"${subject.toLowerCase()}"`, subject]) {
      const p = await get(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=ddc,lcc&limit=30&lang=en`)
      if (this.shut || p.state !== 'open') return
      let docs: { ddc?: string[]; lcc?: string[] }[] = []
      try { docs = JSON.parse(p.html).docs ?? [] } catch { return }
      const s = shelfOf(docs.flatMap(d => d.ddc ?? []), docs.flatMap(d => d.lcc ?? []))
      if (s === 'General' && q !== subject) continue
      this.db.run(`update courses set shelf=? where id=? and shelf=''`, s, id)
      return this.tell({ kind: 'courses' })
    }
  }
  async settleIn() { for (const c of this.db.all(`select id from courses where trashed=0 and shelf=''`)) { if (this.shut) return; await this.shelve(c.id).catch(() => {}) } }
  private task(key: string, tell: () => void, run: (signal: AbortSignal) => Promise<void>, failed: (why: string) => void) {
    if (this.jobs.has(key)) return
    const c = new AbortController(), live = () => this.jobs.get(key) === c
    this.jobs.set(key, c)
    tell()
    run(c.signal).catch(e => { if (live() && !c.signal.aborted) failed(e instanceof Error ? e.message : String(e)) }).finally(() => { if (live()) { this.jobs.delete(key); tell() } })
  }
  private checkPage(course: number, week: number) {
    this.pages.ready(course, week)
    const brain = this.brain(this.meter('Checking a notebook page'))
    this.task(`check:${course}:${week}`, () => this.tell({ kind: 'pages' }), s => this.pages.check(brain, course, week, s), why => this.pages.failed(course, week, why))
  }
  private advise(key: string, asked: boolean) {
    if (!/^(books|course:\d+)$/.test(key) || !asked && this.adviser.get(key)) return
    if (key !== 'books') this.course(+key.slice(7))
    let brain: Brain | null = null
    try { brain = this.brain(this.meter('Suggesting what is next')) } catch (e) { if (asked && key === 'books') throw e }
    this.task(`ideas:${key}`, () => this.tell({ kind: 'ideas' }), s => this.adviser.suggest(brain, key, s), why => this.adviser.failed(key, why))
  }
  private closed(item: number) { const c = this.db.get('select course_id from items where id=? and extra=0', item)?.course_id; if (c && this.finished(c)) { this.advise(`course:${c}`, false); this.tell({ kind: 'courses' }) } }
  private put(key: string, value: unknown) { this.db.run('insert or replace into settings(key, value) values(?,?)', key, JSON.stringify(value)) }
  private resume(): Resume | null {
    const last = this.db.get(`select value from settings where key='last'`)
    if (!last) return null
    const v: { item: number; part: number } = JSON.parse(last.value), find = (id: number) => this.db.get('select i.*, c.title course, c.materials from items i join courses c on c.id=i.course_id where i.id=? and c.trashed=0', id)
    let r = find(v.item), fresh = false
    if (r?.done) { r = this.db.get('select id from items where course_id=? and extra=0 and done=0 order by (week>? or week=? and position>?) desc, week, position limit 1', r.course_id, r.week, r.week, r.position); r = r && find(r.id); fresh = true }
    if (!r) return null
    const part = fresh ? 0 : v.part, m = (JSON.parse(r.materials) as Record<string, Material>)[JSON.parse(r.refs)[part]], p = m && !fresh ? this.desk.place(m.url) : null
    const clock = (s: number) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`
    return { itemId: r.id, part, title: r.title, course: r.course, courseId: r.course_id, kind: r.kind, fresh, spot: !p ? '' : p.page ? `page ${p.page}` : p.spot > 5 && m.kind === 'video' ? clock(p.spot) : '' }
  }
  private moveItem(id: number, week: number) {
    const r = this.db.get('select course_id, week from items where id=?', id)
    if (!r) throw new Error('That lesson no longer exists.')
    const w = this.course(r.course_id).weeks.find(x => x.n === week)
    if (!w) throw new Error('That week no longer exists.')
    if (r.week === week) return
    this.db.run('update items set week=?, due=?, position=(select coalesce(max(position),0)+1 from items where course_id=?) where id=?', week, shift(w.starts, 6), r.course_id, id)
    this.tell({ kind: 'courses' })
  }
  addPic(bytes: Uint8Array): string {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('That is not a picture.')
    if (bytes.length > 20_000_000) throw new Error('That picture is too large.')
    const file = createHash('sha256').update(bytes).digest('hex').slice(0, 32) + '.jpg', at = join(this.pics, file)
    if (!existsSync(at)) writeFileSync(at, bytes, { mode: 0o600 })
    return file
  }
  copy(): number {
    const to = this.settings().copies
    if (!to) return 0
    const { files } = copyNotes(this.db, this.pics, to)
    this.put('copied', this.now())
    return files
  }
  private think(text: string): number {
    text = String(text).trim().slice(0, 5000)
    if (!text) throw new Error('Write the thought first.')
    const id = this.db.run('insert into thoughts(text, made) values(?,?)', text, this.now())
    this.tell({ kind: 'thoughts' })
    return id
  }
  private keep(id: number, to: string) {
    const t = this.db.get('select text from thoughts where id=? and trashed=0', id), [kind, a, b] = to.split(':')
    if (!t) throw new Error('That thought is no longer there.')
    const html = (t.text as string).split(/\n+/).map(l => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`).join('')
    this.db.tx(() => {
      if (kind === 'page') this.pages.append(+a, +b, html)
      else if (kind === 'book') this.books.learn({ bookId: +a, html, spot: '' })
      else if (kind === 'wish') this.adviser.wish(t.text)
      else throw new Error('Choose where to put it.')
      this.db.run('update thoughts set trashed=? where id=?', this.now(), id)
    })
    this.tell({ kind: 'thoughts' }); this.tell({ kind: 'pages' }); this.tell({ kind: 'ideas' })
  }
  private halt(id: number) { const key = `book:${id}`; this.jobs.get(key)?.abort(); this.jobs.delete(key) }
  timeUp(): { title: string; body: string } | null {
    const r = this.db.all(`select w.item_id id, w.began, w.minutes, i.title from works w join items i on i.id=w.item_id where w.state='draft' and w.began>0 and w.minutes>0`).find(r => !this.rung.has(r.id) && r.began + r.minutes * 60000 <= this.now())
    if (!r) return null
    this.rung.add(r.id)
    return this.now() - r.began - r.minutes * 60000 > 300000 ? null : { title: 'Time is up', body: `${r.title} was set for ${r.minutes} minutes. Turn in what you have, or finish it first.` }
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
    search: (id: number) => { const s = this.search(id); return { ...s, unmet: this.unmet(s.found?.before ?? []) } },
    know: (topic: string, on: boolean) => { const l = this.settings().known.filter(t => t !== topic); this.api.setSettings({ known: on ? [...l, topic] : l }) },
    find: (subject: string, level: Level) => this.startSearch(subject, level),
    stopFind: (id: number) => { this.jobs.get(`search:${id}`)?.abort() },
    forget: (id: number) => { this.jobs.get(`search:${id}`)?.abort(); this.db.run('delete from searches where id=?', id) },
    enroll: (searchId: number, option: number, want: Want) => this.enroll(searchId, option, want),
    stopEnroll: (searchId: number, option: number) => { this.jobs.get(`build:${searchId}:${option}`)?.abort() },
    courses: () => this.courses(),
    course: (id: number) => this.course(id),
    supplement: (id: number) => this.supplement(id),
    stopSupplement: (id: number) => { this.jobs.get(`extras:${id}`)?.abort() },
    dropExtra: (id: number, on: boolean) => { this.db.run('update items set extra=? where id=? and extra>0', on ? 2 : 1, id); this.tell({ kind: 'courses' }) },
    today: () => this.today(),
    lesson: (id: number) => this.lesson(id),
    open: (url: string) => open(this.files, url),
    notes: (q: string, courseId?: number) => this.desk.notes(q, courseId),
    saveNote: (itemId: number, html: string) => this.desk.saveNote(itemId, html),
    facts: (o: Parameters<Desk['facts']>[0]) => this.desk.facts(o),
    saveFact: (f: FactInput) => { const id = this.desk.saveFact(f); this.tell({ kind: 'cards' }); return id },
    dropFact: (id: number, on: boolean) => { this.desk.dropFact(id, on); this.tell({ kind: 'cards' }) },
    counts: (courseId?: number) => this.desk.counts(courseId),
    study: (courseId?: number, prefer?: number) => this.desk.study(courseId, prefer),
    answer: (id: number, rating: Rating, ms: number) => { this.desk.answer(id, rating, ms); this.tell({ kind: 'cards' }) },
    undo: () => { const id = this.desk.undo(); this.tell({ kind: 'cards' }); return id },
    marks: (url: string) => this.desk.marks(url),
    addMark: (m: Omit<Mark, 'id'>) => this.desk.addMark(m),
    dropMark: (id: number) => this.desk.dropMark(id),
    place: (url: string) => this.desk.place(url),
    setPlace: (url: string, spot: number, page?: number) => this.desk.setPlace(url, spot, page),
    recent: () => this.recent(),
    lookUp: (q: string) => lookUp(q),
    thumb: (cover: number) => thumb(cover),
    books: (q?: string) => this.books.all(q).map(b => ({ ...b, busy: this.jobs.has(`book:${b.id}`) })),
    book: (id: number) => ({ ...this.books.one(id), busy: this.jobs.has(`book:${id}`) }),
    addBook: (b: BookHit | BookInput, state?: Shelved) => this.addBook(b, state),
    shelveBook: (id: number, state: Shelved) => { const was = this.books.one(id); this.books.shelve(id, state); if (state === 'read' && !was.finished) this.books.finish(id, local(this.now())); this.tell({ kind: 'books' }); if (was.state === 'want' && state !== 'want' && was.by === 'library') try { this.catalog(id, 0, true) } catch {} },
    shelveCourse: (id: number, shelf: string) => { if (!SHELVES.includes(shelf as never)) throw new Error('Choose a subject.'); this.db.run('update courses set shelf=? where id=?', shelf, id) },
    notebook: () => this.pages.books(local(this.now()), id => this.finished(id)),
    sheet: (courseId: number, week: number) => ({ ...this.pages.sheet(courseId, week, this.items(courseId, true)), busy: this.jobs.has(`check:${courseId}:${week}`) }),
    savePage: (courseId: number, week: number, html: string) => this.pages.save(courseId, week, html),
    remember: (courseId: number, week: number, html: string) => this.pages.remember(courseId, week, html),
    unseal: (courseId: number, week: number) => { this.pages.unseal(courseId, week); this.tell({ kind: 'pages' }) },
    checkPage: (courseId: number, week: number) => this.checkPage(courseId, week),
    stopCheck: (courseId: number, week: number) => { this.jobs.get(`check:${courseId}:${week}`)?.abort() },
    settleCheck: (courseId: number, week: number, kind: 'missed' | 'wrong', at: number) => { this.pages.settle(courseId, week, kind, at); this.tell({ kind: 'pages' }) },
    findPages: (q: string) => this.pages.find(q),
    addPic: (bytes: Uint8Array) => this.addPic(bytes),
    ideas: (key: string) => { const i = this.adviser.get(key), busy = this.jobs.has(`ideas:${key}`); return i || busy ? { courses: [], books: [], error: '', at: 0, ...i, busy } : null },
    advise: (key: string) => this.advise(key, true),
    stopAdvise: (key: string) => { this.jobs.get(`ideas:${key}`)?.abort() },
    dropIdea: (key: string, kind: 'courses' | 'books', name: string) => { this.adviser.drop(key, kind, name); this.tell({ kind: 'ideas' }) },
    wishes: () => this.adviser.wishes(),
    wish: (subject: string, why?: string) => { const id = this.adviser.wish(subject, why); this.tell({ kind: 'ideas' }); return id },
    unwish: (id: number, on: boolean) => { this.adviser.unwish(id, on); this.tell({ kind: 'ideas' }) },
    thoughts: (): Thought[] => this.db.all('select id, text, made from thoughts where trashed=0 order by id desc'),
    think: (text: string) => this.think(text),
    keepThought: (id: number, to: string) => this.keep(id, to),
    dropThought: (id: number, on: boolean) => { this.db.run('update thoughts set trashed=? where id=?', on ? this.now() : 0, id); this.tell({ kind: 'thoughts' }) },
    seek: (q: string) => seek(this.db, q),
    visit: (item: number, part: number) => this.put('last', { item, part }),
    resume: () => this.resume(),
    moveItem: (id: number, week: number) => this.moveItem(id, week),
    weak: () => weak(this.db),
    clear: (key: string, on: boolean) => { if (on) this.db.run('insert or replace into cleared(key, at) values(?,?)', key, this.now()); else this.db.run('delete from cleared where key=?', key) },
    atlas: () => atlas(this.db),
    copyNow: () => this.copy(),
    editBook: (id: number, b: BookInput) => { this.halt(id); this.books.edit(id, b); this.tell({ kind: 'books' }) },
    sortBook: (id: number) => this.catalog(id, 0, true),
    finishBook: (id: number, day: string) => { this.books.finish(id, day); this.tell({ kind: 'books' }) },
    dropBook: (id: number, on: boolean) => { if (on) this.halt(id); this.books.drop(id, on); this.tell({ kind: 'books' }) },
    learned: (q: string) => this.books.learned(q),
    learn: (l: Parameters<Books['learn']>[0]) => { const id = this.books.learn(l); this.tell({ kind: 'books' }); return id },
    unlearn: (id: number, on: boolean) => { this.books.unlearn(id, on); this.tell({ kind: 'books' }) },
    waiting: () => this.works.waiting(),
    begin: (id: number, minutes: number) => { this.works.begin(id, minutes); this.tell({ kind: 'work', item: id }) },
    saveWork: (id: number, html: string) => this.works.save(id, html),
    addFile: async (id: number, name: string, bytes: Uint8Array) => { const f = await this.works.add(id, name, bytes); this.tell({ kind: 'work', item: id }); return f },
    dropFile: (id: number, file: string) => { this.works.remove(id, file); this.tell({ kind: 'work', item: id }) },
    toJpeg: (bytes: Uint8Array, ext: string) => this.tools.photo(bytes, ext),
    turnIn: (id: number, suggest: boolean) => { this.works.turnIn(id); this.closed(id); if (suggest) this.suggest(id); else this.tell({ kind: 'work', item: id }) },
    suggest: (id: number) => this.suggest(id),
    stopWork: (id: number) => { this.jobs.get(`grade:${id}`)?.abort(); this.jobs.get(`write:${id}`)?.abort() },
    confirm: (id: number, points: number[]) => { this.works.confirm(id, points); this.tell({ kind: 'work', item: id }) },
    score: (id: number, points: number, outOf: number) => { this.works.score(id, points, outOf); this.tell({ kind: 'work', item: id }) },
    reopen: (id: number) => { this.jobs.get(`grade:${id}`)?.abort(); this.works.reopen(id); this.tell({ kind: 'work', item: id }) },
    write: (id: number) => this.write(id),
    check: (id: number, on: boolean) => {
      if (!on && ['in', 'graded'].includes(this.works.get(id)?.state ?? '')) throw new Error('This is turned in. Open it and choose "Do it again" to start over.')
      this.db.run('update items set done=? where id=?', on ? this.now() : 0, id)
      if (on) this.closed(id) },
    move: (id: number, starts: string) => this.move(id, starts),
    drop: (id: number, on: boolean) => { this.db.run('update courses set trashed=? where id=?', on ? this.now() : 0, id) },
    spent: () => ({ total: this.db.get('select coalesce(sum(dollars),0) d from spend')!.d as number, month: this.month() }),
  }
}
export type Api = { [K in keyof Core['api']]: (...a: Parameters<Core['api'][K]>) => Promise<Awaited<ReturnType<Core['api'][K]>>> }
export type { Found }
