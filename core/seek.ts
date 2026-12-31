import type { Db } from './db.ts'
import { words } from './desk.ts'
import type { Hit } from './types.ts'

const around = (text: string, q: string) => { const t = text.replace(/\s+/g, ' '), at = t.toLowerCase().indexOf(q.toLowerCase().split(/\s+/)[0]), from = Math.max(0, at - 40); return (from ? '…' : '') + t.slice(from, from + 120) }
export function seek(db: Db, q: string): Hit[] {
  const w = words(q)
  if (!w.length) return []
  const find = (sql: string, text: string, order: string) => db.all(`${sql}${` and (${text}) like ? escape '\\'`.repeat(w.length)} order by ${order} limit 6`, ...w)
  return [
    ...find('select id, title, info from courses c where trashed=0', 'title', 'made desc').map((r): Hit => ({ kind: 'course', title: r.title, sub: JSON.parse(r.info).option?.school ?? '', to: 'course/' + r.id })),
    ...find('select i.id, i.title, i.week, c.title course from items i join courses c on c.id=i.course_id where c.trashed=0 and (i.extra=0 or i.extra=1 and (select count(*) from items j where j.course_id=i.course_id and j.week=i.week and j.extra=1 and j.position<i.position)<2)', 'i.title', 'c.made desc, i.week, i.position').map((r): Hit => ({ kind: 'lesson', title: r.title, sub: `${r.course}, week ${r.week}`, to: 'study/' + r.id })),
    ...find(`select p.course_id, p.week, p.text, c.title course from pages p join courses c on c.id=p.course_id where c.trashed=0 and p.text<>''`, 'p.text', 'p.at desc').map((r): Hit => ({ kind: 'page', title: `${r.course}, week ${r.week}`, sub: around(r.text, q), to: `notebook/${r.course_id}/${r.week}` })),
    ...find(`select n.item_id, n.text, i.title from notes n join items i on i.id=n.item_id join courses c on c.id=n.course_id where c.trashed=0 and n.text<>''`, 'n.text', 'n.at desc').map((r): Hit => ({ kind: 'note', title: r.title, sub: around(r.text, q), to: 'study/' + r.item_id })),
    ...find('select id, title, author from books where trashed=0', `title || ' ' || author || ' ' || topics`, 'made desc').map((r): Hit => ({ kind: 'book', title: r.title, sub: r.author, to: 'book/' + r.id })),
    ...find('select l.book_id, l.text, b.title from learned l join books b on b.id=l.book_id where l.trashed=0 and b.trashed=0', 'l.text', 'l.id desc').map((r): Hit => ({ kind: 'learned', title: r.title, sub: around(r.text, q), to: 'book/' + r.book_id })),
    ...find('select f.id, f.text, c.title course from facts f join courses c on c.id=f.course_id where f.trashed=0 and c.trashed=0', 'f.text', 'f.id desc').map((r): Hit => ({ kind: 'card', title: around(r.text, q), sub: r.course, to: 'cards/' + r.id })),
    ...find('select id, text from thoughts where trashed=0', 'text', 'id desc').map((r): Hit => ({ kind: 'thought', title: around(r.text, q), sub: '', to: 'notes/thoughts' })),
    ...find('select id, subject, why from wishes where trashed=0', 'subject', 'id desc').map((r): Hit => ({ kind: 'wish', title: r.subject, sub: r.why, to: 'find' })),
  ]
}
