import type { Db } from './db.ts'
import type { Atlas, Dot, GradeRow, Tie, Weak, Week } from './types.ts'
import { plain } from './desk.ts'

export const NEAR: Record<string, string[]> = {
  'Arts and design': ['Music', 'History', 'Literature and writing', 'Philosophy'], 'Biography': ['History', 'Literature and writing'], 'Biology and nature': ['Chemistry', 'Health and medicine', 'Earth and environment', 'Psychology', 'Gardening and farming'],
  'Business and management': ['Economics and money', 'Psychology', 'Law'], 'Chemistry': ['Physics and astronomy', 'Biology and nature', 'Food and home'], 'Computing': ['Mathematics', 'Engineering and technology', 'Philosophy'],
  'Earth and environment': ['Physics and astronomy', 'Biology and nature', 'Geography and travel'], 'Economics and money': ['Mathematics', 'Politics and government', 'Business and management', 'Psychology'], 'Education': ['Psychology', 'Society and culture'],
  'Engineering and technology': ['Physics and astronomy', 'Mathematics', 'Computing'], 'Food and home': ['Chemistry', 'Gardening and farming', 'Society and culture'], 'Gardening and farming': ['Biology and nature', 'Earth and environment', 'Food and home'],
  'Geography and travel': ['History', 'Earth and environment', 'Society and culture'], 'Health and medicine': ['Biology and nature', 'Psychology', 'Chemistry'], 'History': ['Politics and government', 'Philosophy', 'Religion', 'Geography and travel'],
  'Language': ['Literature and writing', 'Psychology', 'Society and culture'], 'Law': ['Politics and government', 'Philosophy', 'Economics and money'], 'Literature and writing': ['History', 'Philosophy', 'Language'], 'Mathematics': ['Physics and astronomy', 'Computing', 'Philosophy', 'Economics and money'],
  'Music': ['Physics and astronomy', 'Arts and design', 'History'], 'Philosophy': ['Mathematics', 'Psychology', 'Religion', 'Politics and government'], 'Physics and astronomy': ['Mathematics', 'Chemistry', 'Philosophy', 'Engineering and technology'],
  'Politics and government': ['History', 'Economics and money', 'Law', 'Philosophy'], 'Psychology': ['Biology and nature', 'Philosophy', 'Society and culture', 'Economics and money'], 'Religion': ['Philosophy', 'History', 'Literature and writing'],
  'Science': ['Physics and astronomy', 'Biology and nature', 'Mathematics'], 'Society and culture': ['Psychology', 'History', 'Politics and government'], 'Sports and games': ['Health and medicine', 'Mathematics', 'Physics and astronomy'], 'General': [],
}
export const WIDE = 164, TALL = 58
const GAP = 14

export function place(dots: Omit<Dot, 'x' | 'y'>[], ties: Pick<Tie, 'a' | 'b'>[]): { dots: Dot[]; width: number; height: number } {
  if (!dots.length) return { dots: [], width: 0, height: 0 }
  const hubs = dots.filter(d => d.kind === 'shelf'), size = new Map(hubs.map(h => [h.shelf, dots.filter(d => d.shelf === h.shelf).length])), reach = 150 + Math.sqrt(dots.length) * 95
  const p = dots.map((d, i) => { const h = hubs.findIndex(x => x.shelf === d.shelf), turn = h / Math.max(1, hubs.length) * 2 * Math.PI - Math.PI / 2, far = hubs.length > 1 ? reach : 0, own = d.kind === 'shelf' ? 0 : 110 + 26 * Math.sqrt(size.get(d.shelf) ?? 1), a = i * 2.399963; return { x: Math.cos(turn) * far * 1.35 + Math.cos(a) * own, y: Math.sin(turn) * far * 0.8 + Math.sin(a) * own * 0.7 } })
  const at = new Map(dots.map((d, i) => [d.key, i])), pull: [number, number, number, number][] = [...dots.flatMap((d, i): [number, number, number, number][] => { const h = at.get('shelf:' + d.shelf); return d.kind !== 'shelf' && h !== undefined ? [[h, i, 130, 0.06]] : [] }), ...ties.flatMap((t): [number, number, number, number][] => { const a = at.get(t.a), b = at.get(t.b); return a !== undefined && b !== undefined ? [[a, b, 230, 0.012]] : [] })]
  for (let step = 0; step < 500; step++) {
    const cool = 1 - step / 500
    for (const [a, b, len, k] of pull) { const dx = p[b].x - p[a].x, dy = p[b].y - p[a].y, d = Math.hypot(dx, dy) || 1, f = (d - len) / d * k * cool; p[a].x += dx * f; p[a].y += dy * f; p[b].x -= dx * f; p[b].y -= dy * f }
    for (const q of p) { q.x *= 1 - 0.004 * cool; q.y *= 1 - 0.008 * cool }
    apart(p)
  }
  for (let i = 0; i < 400 && apart(p); i++);
  const left = Math.min(...p.map(q => q.x)) - WIDE / 2 - 8, top = Math.min(...p.map(q => q.y)) - TALL / 2 - 8
  return { dots: dots.map((d, i) => ({ ...d, x: Math.round(p[i].x - left), y: Math.round(p[i].y - top) })), width: Math.ceil(Math.max(...p.map(q => q.x)) - left + WIDE / 2 + 8), height: Math.ceil(Math.max(...p.map(q => q.y)) - top + TALL / 2 + 8) }
}
function apart(p: { x: number; y: number }[]): boolean {
  let moved = false
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
    const dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, ox = WIDE + GAP - Math.abs(dx), oy = TALL + GAP - Math.abs(dy)
    if (ox <= 0.5 || oy <= 0.5) continue
    moved = true
    if (ox / 2 < oy) { const s = (dx < 0 ? -1 : 1) * ox / 2; p[i].x -= s; p[j].x += s } else { const s = (dy < 0 ? -1 : 1) * oy / 2; p[i].y -= s; p[j].y += s }
  }
  return moved
}

export function atlas(db: Db): Atlas {
  const courses = db.all('select c.id, c.title, c.shelf, (select count(*) from items where course_id=c.id and extra=0) n, (select count(*) from items where course_id=c.id and extra=0 and done>0) done from courses c where c.trashed=0 order by c.id'), books = db.all('select id, title, shelf, state, links from books where trashed=0 order by id')
  const shelf = (s: string) => s || 'General', found: Omit<Dot, 'x' | 'y'>[] = [...courses.map(c => ({ key: 'course:' + c.id, kind: 'course' as const, id: c.id, title: c.title, shelf: shelf(c.shelf), note: c.n && c.done === c.n ? 'Finished' : 'Taking now' })), ...books.map(b => ({ key: 'book:' + b.id, kind: 'book' as const, id: b.id, title: b.title, shelf: shelf(b.shelf), note: b.state === 'read' ? 'Read' : b.state === 'reading' ? 'Reading now' : 'Want to read' }))]
  const learned = found.filter(d => d.note !== 'Want to read'), shelves = [...new Set(found.map(d => d.shelf))].sort(), known = new Set(learned.map(d => d.shelf)), keys = new Set(found.map(d => d.key)), ties = new Map<string, Tie>()
  const tie = (a: string, b: string, why: string, own: boolean) => { if (a === b || !keys.has(a) || !keys.has(b)) return; const k = [a, b].sort().join('|'), t = ties.get(k); if (!t) ties.set(k, { a, b, why, own }); else if (own) t.own = true }
  for (const b of books) for (const l of JSON.parse(b.links)) tie('book:' + b.id, `${l.kind}:${l.id}`, l.why, false)
  const owner = new Map(db.all('select id, course_id from items').map((r): [number, number] => [r.id, r.course_id])), read = (from: string, html: string) => { for (const m of html.matchAll(/#\/(study|course|book|notebook)\/(\d+)/g)) tie(from, m[1] === 'book' ? 'book:' + m[2] : 'course:' + (m[1] === 'study' ? owner.get(+m[2]) : m[2]), 'You linked these in your notes', true) }
  for (const r of db.all(`select course_id, html from notes where html like '%#/%' union all select course_id, html from pages where html like '%#/%'`)) read('course:' + r.course_id, r.html)
  for (const r of db.all(`select book_id, html from learned where trashed=0 and html like '%#/%'`)) read('book:' + r.book_id, r.html)
  const hubs = shelves.map(s => ({ key: 'shelf:' + s, kind: 'shelf' as const, id: 0, title: s, shelf: s, note: '' })), near = new Map<string, string>()
  for (const s of [...known].sort((a, b) => learned.filter(d => d.shelf === b).length - learned.filter(d => d.shelf === a).length)) for (const n of NEAR[s] ?? []) if (!known.has(n) && !near.has(n)) near.set(n, s)
  return { ...place([...hubs, ...found], [...ties.values()]), ties: [...ties.values()], near: [...near].map(([shelf, from]) => ({ shelf, from })).slice(0, 8) }
}

export function weak(db: Db): Weak[] {
  const out = new Map<string, Weak>(), cleared = new Set(db.all('select key from cleared').map(r => r.key)), names = new Map(db.all('select i.id, i.title, i.week, i.course_id from items i join courses c on c.id=i.course_id where c.trashed=0').map((r): [number, { title: string; week: number; course_id: number }] => [r.id, r])), courses = new Map(db.all('select id, title, weeks from courses where trashed=0').map((r): [number, { title: string; weeks: Week[] }] => [r.id, { title: r.title, weeks: JSON.parse(r.weeks) as Week[] }]))
  const spot = (item: number): Weak | null => {
    const i = names.get(item), c = i && courses.get(i.course_id)
    if (!i || !c) return null
    const k = `${i.course_id}:${i.week}`, w = out.get(k) ?? { courseId: i.course_id, course: c.title, week: i.week, title: c.weeks.find(x => x.n === i.week)?.title ?? '', lessons: [], questions: [], cards: [], weight: 0 }
    out.set(k, w)
    return w
  }
  const lesson = (w: Weak, id: number) => { const i = names.get(id); if (i && !w.lessons.some(l => l.id === id)) w.lessons.push({ id, title: i.title }) }
  for (const r of db.all(`select item_id, sent, result from works where state='graded' and result is not null`)) {
    const res = JSON.parse(r.result), missed = (res.rows as GradeRow[]).map((q, i) => ({ q, key: `${r.item_id}:${r.sent}:${i}` })).filter(x => x.q.points < x.q.outOf && !cleared.has(x.key))
    if (!missed.length) continue
    const back: number[] = (res.review ?? []).filter((n: number) => names.has(n)), w = spot(back[0] ?? r.item_id)
    if (!w) continue
    for (const { q, key } of missed) { w.questions.push({ key, itemId: r.item_id, from: names.get(r.item_id)?.title ?? '', label: q.label, question: q.question, why: q.why }); w.weight += 1 + (q.outOf ? 1 - q.points / q.outOf : 0) }
    back.forEach(n => lesson(w, n))
  }
  for (const c of db.all('select f.id, f.front, f.item_id, max(c.lapses) lapses from cards c join facts f on f.id=c.fact_id where f.trashed=0 and f.item_id is not null and c.lapses>=2 and c.interval<21 group by f.id')) {
    const w = spot(c.item_id)
    if (!w) continue
    w.cards.push({ id: c.id, front: plain(c.front.replace(/\{\{c\d+::|\}\}/g, '')).slice(0, 200), lapses: c.lapses }); w.weight += Math.min(3, c.lapses) / 2; lesson(w, c.item_id)
  }
  return [...out.values()].sort((a, b) => b.weight - a.weight)
}
