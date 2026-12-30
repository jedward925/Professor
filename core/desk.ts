import { clozeNumbers } from './cloze.ts'
import type { Db } from './db.ts'
import { label, outcomes } from './schedule.ts'
import type { Card, Color, Fact, FactKind, FactRow, Mark, Note, Rating, Rect, Study, Tally } from './types.ts'
import { dayOf, dayStart, strip } from './util.ts'

const COLS = ['state', 'due_at', 'due_day', 'stability', 'difficulty', 'reps', 'lapses', 'interval', 'step', 'last_review'] as const
const SOON = 20 * 60000
export const plain = (html: string) => strip(html.replace(/<(span|div)[^>]*\bdata-latex="([^"]*)"[^>]*>(?:<\/\1>)?/g, ' $2 '))
const tame = (html: string) => html.replace(/data-latex="([^"]*)"/g, (_, x: string) => `data-latex="${x.replace(/\}(?=\})/g, '} ').replace(/\{(?=\{)/g, '{ ').replace(/:(?=:)/g, ': ')}"`)
export const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8).map(w => `%${w.replace(/[\\%_]/g, '\\$&')}%`)
export interface FactInput { id?: number; courseId: number; itemId: number | null; kind: FactKind; front: string; back: string; quote: string; spot: string }

export class Desk {
  private undos: { card: Card; review: number }[] = []
  constructor(private db: Db, private now: () => number, private newPerDay: () => number) {}

  note(itemId: number): string { return this.db.get('select html from notes where item_id=?', itemId)?.html ?? '' }
  notes(q: string, courseId = 0): Note[] {
    const w = words(q)
    return this.db.all(`select n.*, i.title, i.week, c.title course from notes n join items i on i.id=n.item_id join courses c on c.id=n.course_id where c.trashed=0 and n.text<>''${courseId ? ' and n.course_id=?' : ''}${` and (i.title || ' ' || n.text) like ? escape '\\'`.repeat(w.length)} order by c.made desc, c.id, i.week, i.position limit 1000`, ...(courseId ? [courseId] : []), ...w)
      .map(r => ({ itemId: r.item_id, courseId: r.course_id, title: r.title, course: r.course, week: r.week, html: r.html, at: r.at }))
  }
  saveNote(itemId: number, html: string) {
    const i = this.db.get('select course_id from items where id=?', itemId)
    if (!i) throw new Error('That lesson no longer exists.')
    this.db.run('insert into notes(item_id, course_id, html, text, at) values(?,?,?,?,?) on conflict(item_id) do update set html=excluded.html, text=excluded.text, at=excluded.at', itemId, i.course_id, html, plain(html), this.now())
  }

  private due(c: Card): string { if (!c.state) return 'New'; const d = c.due_day - dayOf(this.now()); return c.state !== 2 || d <= 0 ? 'Due now' : d === 1 ? 'Tomorrow' : new Date(dayStart(c.due_day)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }
  private row(r: any): FactRow { return { id: r.id, courseId: r.course_id, itemId: r.item_id, kind: r.kind, front: r.front, back: r.back, quote: r.quote, spot: r.spot, made: r.made, course: r.course, item: r.item ?? '', due: '' } }
  facts(o: { q?: string; courseId?: number; itemId?: number }): FactRow[] {
    const w = words(o.q ?? '')
    return this.db.all(`select f.*, c.title course, i.title item from facts f join courses c on c.id=f.course_id left join items i on i.id=f.item_id where f.trashed=0 and c.trashed=0${o.courseId ? ' and f.course_id=?' : ''}${o.itemId ? ' and f.item_id=?' : ''}${` and f.text like ? escape '\\'`.repeat(w.length)} order by f.id desc limit 1000`, ...[o.courseId, o.itemId].filter(Boolean), ...w)
      .map(r => { const cards = this.db.all<Card>('select * from cards where fact_id=? order by state=0, due_day, due_at', r.id); return { ...this.row(r), due: cards[0] ? this.due(cards[0]) : '' } })
  }
  saveFact(f: FactInput): number {
    const front = tame(f.front), back = tame(f.back), nums = f.kind === 'fill' ? clozeNumbers(front) : [0]
    if (!plain(front) && !/<img/.test(front)) throw new Error('Write the front of the card first.')
    if (f.kind === 'ask' && !plain(back)) throw new Error('Write the answer first.')
    if (!nums.length) throw new Error('Select the words to hide, then press Hide.')
    const text = plain(front.replace(/\{\{c\d+::|\}\}/g, '') + ' ' + back)
    return this.db.tx(() => {
      const id = f.id ?? this.db.run('insert into facts(course_id, item_id, kind, front, back, quote, spot, text, made) values(?,?,?,?,?,?,?,?,?)', f.courseId, f.itemId, f.kind, front, back, f.quote, f.spot, text, this.now())
      if (f.id) this.db.run('update facts set course_id=?, kind=?, front=?, back=?, text=? where id=?', f.courseId, f.kind, front, back, text, id)
      const have = this.db.all('select id, ord from cards where fact_id=?', id)
      for (const c of have) if (!nums.includes(c.ord)) this.db.run('delete from cards where id=?', c.id)
      for (const n of nums) if (!have.some(c => c.ord === n)) this.db.run('insert into cards(fact_id, ord) values(?,?)', id, n)
      if (f.id) this.undos = this.undos.filter(u => u.card.fact_id !== id)
      return id
    })
  }
  dropFact(id: number, on: boolean) { this.db.run('update facts set trashed=? where id=?', on ? this.now() : 0, id) }

  private pool(courseId?: number): { learning: Card[]; review: Card[]; fresh: Card[] } {
    const now = this.now(), today = dayOf(now), from = `from cards c join facts f on f.id=c.fact_id join courses k on k.id=f.course_id where f.trashed=0 and k.trashed=0${courseId ? ' and f.course_id=?' : ''}`, p = courseId ? [courseId] : []
    const began = this.db.get('select count(*) n from reviews where was=0 and at>=?', dayStart(today))!.n as number
    const seen = `and not exists (select 1 from cards s where s.fact_id=c.fact_id and s.id<>c.id and s.last_review>=?)`
    return {
      learning: this.db.all<Card>(`select c.* ${from} and c.state in (1,3) and c.due_day<=? order by c.due_at`, ...p, today),
      review: this.db.all<Card>(`select c.* ${from} and c.state=2 and c.due_day<=? order by c.due_day, (c.id * 7919) % 1009`, ...p, today),
      fresh: this.db.all<Card>(`select c.* ${from} and c.state=0 ${seen} group by c.fact_id having c.ord=min(c.ord) order by c.id limit ?`, ...p, dayStart(today), Math.max(0, this.newPerDay() - began)),
    }
  }
  counts(courseId?: number): Tally { const g = this.pool(courseId); return { fresh: g.fresh.length, learning: g.learning.length, review: g.review.length } }
  study(courseId?: number, prefer?: number): Study {
    const now = this.now(), g = this.pool(courseId), counts = { fresh: g.fresh.length, learning: g.learning.length, review: g.review.length }
    const ready = g.learning.find(c => c.due_at <= now), mixed = g.review.length && (!g.fresh.length || this.turn() % 4) ? g.review[0] : g.fresh[0]
    const wanted = prefer ? [...g.learning, ...g.review, ...g.fresh].find(c => c.id === prefer) : undefined
    const pick = wanted ?? ready ?? mixed ?? g.learning.find(c => c.due_at <= now + SOON)
    if (!pick) return { next: null, counts, waitUntil: g.learning[0]?.due_at ?? 0, undo: !!this.undos.length }
    const f = this.db.get('select f.*, c.title course, i.title item from facts f join courses c on c.id=f.course_id left join items i on i.id=f.item_id where f.id=?', pick.fact_id), out = outcomes(pick, now)
    return { next: { card: pick, fact: this.row(f), previews: { 1: label(out[1], now), 2: label(out[2], now), 3: label(out[3], now), 4: label(out[4], now) } }, counts, waitUntil: 0, undo: !!this.undos.length }
  }
  private turn() { return this.db.get('select count(*) n from reviews where at>=?', dayStart(dayOf(this.now())))!.n as number }
  answer(id: number, rating: Rating, ms: number) {
    const c = this.db.get<Card>('select * from cards where id=?', id)
    if (!c) throw new Error('That card no longer exists.')
    if (![1, 2, 3, 4].includes(rating)) throw new Error('Unknown answer.')
    const o = outcomes(c, this.now())[rating]
    this.db.tx(() => {
      this.db.run(`update cards set ${COLS.map(k => k + '=?').join(',')} where id=?`, ...COLS.map(k => o[k]), id)
      this.undos.push({ card: c, review: this.db.run('insert into reviews(card_id, rating, was, interval, ms, at) values(?,?,?,?,?,?)', id, rating, c.state, o.interval, Math.min(600000, Math.max(0, Math.round(ms) || 0)), this.now()) })
    })
    if (this.undos.length > 60) this.undos.shift()
  }
  undo(): number {
    const u = this.undos.pop()
    if (!u) return 0
    this.db.tx(() => { this.db.run(`update cards set ${COLS.map(k => k + '=?').join(',')} where id=?`, ...COLS.map(k => u.card[k]), u.card.id); this.db.run('delete from reviews where id=?', u.review) })
    return u.card.id
  }

  marks(url: string): Mark[] { return this.db.all('select * from marks where url=? order by page, id', url).map(r => ({ id: r.id, url: r.url, page: r.page, rects: JSON.parse(r.rects) as Rect[], quote: r.quote, color: r.color as Color })) }
  addMark(m: Omit<Mark, 'id'>): number { return this.db.run('insert into marks(url, page, rects, quote, color, made) values(?,?,?,?,?,?)', m.url, m.page, JSON.stringify(m.rects), m.quote, m.color, this.now()) }
  dropMark(id: number) { this.db.run('delete from marks where id=?', id) }
  place(url: string): { spot: number; page: number } | null { const r = this.db.get('select spot, page from places where url=?', url); return r ? { spot: r.spot, page: r.page } : null }
  setPlace(url: string, spot: number, page = 0) { if (Number.isFinite(spot) && spot >= 0) this.db.run('insert or replace into places(url, spot, page, at) values(?,?,?,?)', url, spot, Math.round(page) || 0, this.now()) }
}
export type { Fact }
