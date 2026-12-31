import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { place, TALL, WIDE } from '../core/atlas.ts'
import type { Brain, Write } from '../core/claude.ts'
import { Core } from '../core/core.ts'
import { match, rank, same } from '../core/ideas.ts'
import { markdown } from '../core/markdown.ts'
import { useFetch } from '../core/net.ts'
import { named } from '../core/shelves.ts'
import type { Tools } from '../core/work.ts'

const tools: Tools = { pdf: async () => ({ text: '', pages: 1 }), photo: async b => b, words: async () => '' }, jpg = new Uint8Array([0xff, 0xd8, 1])
const noon = new Date(2027, 0, 20, 12).getTime(), json = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } })
let dir = '', core: Core, now = noon, sent: Write[] = [], brain: Brain | null, answer: (w: Write) => unknown = () => ({}), found: any = {}, asked: any = null
const start = () => { core = new Core(dir, () => { if (!brain) throw new Error('Connect Claude in Settings first.'); return brain }, () => {}, tools, () => now); core.adviser.pause = 0 }
const LIB = [{ key: '/works/OL1W', title: 'The Selfish Gene', author_name: ['Richard Dawkins'], ratings_average: 4.1, ratings_count: 300, cover_i: 4 }, { key: '/works/OL2W', title: 'Molecular Biology of the Cell', author_name: ['Bruce Alberts'], ratings_average: 5, ratings_count: 1 }, { key: '/works/OL3W', title: 'Lives of a Cell', author_name: ['Lewis Thomas'], ratings_average: 3.2, ratings_count: 90 }]
beforeEach(() => {
  now = noon; sent = []; found = { subject: 'X', verdict: 'solid', before: [], options: [] }; asked = null; brain = { research: async o => { asked = o; return found }, write: async w => { sent.push(w); return answer(w) } }
  useFetch(async u => { const q = decodeURIComponent(u).toLowerCase(), r = q.includes('openlibrary') ? json({ docs: q.includes('fields=ddc') ? [{ ddc: ['571.6'] }] : LIB.filter(b => q.includes(b.title.toLowerCase().split(' ').at(-1)!)) }) : new Response('<html></html>', { headers: { 'content-type': 'text/html' } }); Object.defineProperty(r, 'url', { value: u }); return r })
  dir = mkdtempSync(join(tmpdir(), 'professor-')); start()
})
afterEach(() => { core.close(); rmSync(dir, { recursive: true }) })
const course = (title = 'Cell Biology', books: object[] = []) => {
  const id = core.db.run(`insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values(?,?,'[{"name":"Homework","percent":100}]','suggested','','2027-01-11',6,?,?,?)`, title, JSON.stringify({ subject: title, before: [], option: { title, school: 'State', level: 'Introductory', sources: [], books } }), JSON.stringify([1, 2, 3].map(n => ({ n, title: `Topic ${n}`, aim: `Aim ${n}`, starts: `2027-01-${11 + 7 * (n - 1)}` }))), JSON.stringify({ a1: { id: 'a1', kind: 'video', title: 'V', url: 'https://x.edu/v' }, a2: { id: 'a2', kind: 'reading', title: 'R', url: 'https://x.edu/r.pdf' } }), title.length)
  const items = [[1, 'watch', 'Cells', 'a1'], [1, 'read', 'Membranes', 'a2'], [2, 'watch', 'Energy', 'a1']].map(([w, k, t, r], i) => core.db.run(`insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due) values(?,?,?,?,?,?,'[]','',60,0,?)`, id, w, i, k, t, JSON.stringify([r]), `2027-01-${17 + 7 * (+w - 1)}`))
  return { id, items }
}
const idle = (f: () => unknown) => expect.poll(f).toBeFalsy()

test('a week gathers its rough notes and highlights, and the page and the memory are kept apart', () => {
  const { id, items } = course()
  core.api.saveNote(items[0], '<p>Cells divide</p>'); core.api.saveNote(items[2], '<p>ATP</p>'); core.api.addMark({ url: 'https://x.edu/r.pdf', page: 4, rects: [], quote: 'A thin wall', color: 'green' })
  let s = core.api.sheet(id, 1)
  expect(s).toMatchObject({ title: 'Topic 1', opened: false, html: '', rough: [{ itemId: items[0], html: '<p>Cells divide</p>' }], quotes: [{ itemId: items[1], page: 4, part: 0, quote: 'A thin wall' }], check: null, busy: false })
  core.api.remember(id, 1, '<p>mitosis</p>'); core.api.unseal(id, 1); core.api.savePage(id, 1, '<h2>Division</h2><p>Mine</p>'); s = core.api.sheet(id, 1)
  expect([s.memory, s.opened, s.html]).toEqual(['<p>mitosis</p>', true, '<h2>Division</h2><p>Mine</p>']); expect(core.api.lesson(items[0]).note).toBe('<p>Cells divide</p>')
  expect(core.api.notebook()[0]).toMatchObject({ now: 2, weeks: [{ n: 1, written: true, rough: 1, start: 'Division Mine' }, { n: 2, written: false, rough: 1 }, { n: 3, rough: 0 }] })
  expect(core.api.findPages('division')).toHaveLength(1); expect(() => core.api.savePage(id, 9, 'x')).toThrow('week'); expect(() => core.api.sheet(99, 1)).toThrow('no longer exists')
})
test('checking a page sends only that week, and only when asked', async () => {
  const { id, items } = course(); core.api.saveNote(items[0], '<p>Cells divide</p>'); core.api.saveNote(items[2], '<p>ATP secret</p>'); core.api.savePage(id, 2, '<p>Other week</p>')
  expect(() => core.api.checkPage(id, 1)).toThrow('Write something'); expect(() => core.api.checkPage(id, 3)).toThrow(); expect(sent).toHaveLength(0)
  core.api.savePage(id, 1, '<p>Cells never divide</p>')
  answer = () => ({ missed: [{ what: 'Why they divide', lesson: items[0] }, { what: '', lesson: 1 }], wrong: [{ quote: 'Cells never divide', why: 'Your notes say they do.', lesson: 999 }] })
  core.api.checkPage(id, 1); expect(core.api.sheet(id, 1).busy).toBe(true); await idle(() => core.api.sheet(id, 1).busy)
  expect(sent[0].prompt).toContain('Cells divide'); expect(sent[0].prompt).not.toContain('ATP'); expect(sent[0].prompt).not.toContain('Other week'); expect(sent[0].small).toBeUndefined()
  expect(core.api.sheet(id, 1).check).toEqual({ at: now, missed: [{ what: 'Why they divide', lesson: items[0], title: 'Cells' }], wrong: [{ quote: 'Cells never divide', why: 'Your notes say they do.', lesson: 0, title: '' }] })
  core.api.settleCheck(id, 1, 'wrong', 0); expect(core.api.sheet(id, 1).check!.wrong).toEqual([]); expect(core.api.sheet(id, 1).html).toBe('<p>Cells never divide</p>')
  answer = () => { throw new Error('Claude is busy') }; core.api.checkPage(id, 1); await idle(() => core.api.sheet(id, 1).busy); expect(core.api.sheet(id, 1)).toMatchObject({ error: 'Claude is busy', check: { missed: [{ what: 'Why they divide' }] } })
})
test('finishing a course suggests courses and real, well rated books once', async () => {
  const { id, items } = course('Cell Biology', [{ title: 'Molecular Biology of the Cell', author: 'Bruce Alberts', cost: 'paid', url: '' }]); course('Genetics'); core.api.wish('Virology'); core.api.addBook({ title: 'Lives of a Cell', author: 'Lewis Thomas', year: 0, pages: 0, shelf: 'General', topics: [] })
  answer = w => 'shelf' in (w.schema.properties as object) ? {} : { courses: [{ subject: 'Immunology', kind: 'deeper', why: 'It builds on cells.' }, { subject: 'virology', kind: 'nearby', why: '' }, { subject: 'Genetics', kind: 'nearby', why: '' }], books: [{ title: 'The Selfish Gene', author: 'R. Dawkins', why: 'Evolution.' }, { title: 'The Gene', author: 'Somebody Else', why: '' }, { title: 'Invented Tome', author: 'No One', why: '' }, { title: 'Lives of a Cell', author: 'Lewis Thomas', why: '' }] }
  const n = () => sent.filter(w => 'courses' in (w.schema.properties as object) && !('shelf' in (w.schema.properties as object))).length
  core.api.check(items[0], true); core.api.check(items[1], true); expect(core.api.ideas(`course:${id}`)).toBeNull()
  core.api.check(items[2], true); await idle(() => core.api.ideas(`course:${id}`)!.busy)
  const i = core.api.ideas(`course:${id}`)!
  expect(i.error).toBe(''); expect(i.courses.map(c => c.subject)).toEqual(['Immunology']); expect(i.books.map(b => [b.title, b.raters])).toEqual([['The Selfish Gene', 300], ['Molecular Biology of the Cell', 1]]); expect(i.books[1].assigned).toEqual(['Cell Biology, State'])
  expect(core.api.courses().find(c => c.id === id)!.finished).toBe('2027-01-20'); core.api.check(items[2], false); core.api.check(items[2], true); expect(n()).toBe(1)
  core.api.dropIdea(`course:${id}`, 'books', 'The Selfish Gene'); expect(core.api.ideas(`course:${id}`)!.books).toHaveLength(1)
  const { id: b } = core.api.addBook(i.books[0], 'want'); expect(core.api.book(b)).toMatchObject({ state: 'want', raters: 300, finished: '' }); core.api.shelveBook(b, 'read'); expect(core.api.book(b)).toMatchObject({ state: 'read', finished: '2027-01-20' })
})
test('without an AI, finishing a course still offers the books its own syllabus names', async () => {
  brain = null; const { id, items } = course('Cell Biology', [{ title: 'Molecular Biology of the Cell', author: 'Alberts', cost: 'paid', url: '' }]); items.forEach(i => core.api.check(i, true)); await idle(() => core.api.ideas(`course:${id}`)!.busy)
  expect(core.api.ideas(`course:${id}`)).toMatchObject({ courses: [], books: [{ title: 'Molecular Biology of the Cell' }], error: '' }); expect(() => core.api.advise('books')).toThrow('Connect Claude'); core.api.advise('../x')
})
test('many good ratings beat one perfect one, and books match by title and author', async () => {
  const r = (rating: number, raters: number, n = 0) => rank({ rating, raters, assigned: Array(n).fill('x') }); expect(r(4.2, 300)).toBeGreaterThan(r(5, 1)); expect(r(5, 1, 2)).toBeGreaterThan(r(5, 1)); expect(r(2.5, 200)).toBeLessThan(r(0, 0))
  expect(same('The Selfish Gene: 40th Anniversary')).toBe('selfish gene'); expect((await match('Selfish Gene', 'Dawkins'))?.key).toBe('/works/OL1W'); expect(await match('Selfish Gene', 'Smith')).toBeNull()
})
test('a search is told what is already known, and ticks it', async () => {
  const { items } = course(); items.forEach(i => core.api.check(i, true)); await idle(() => core.api.ideas('course:1')?.busy)
  found = { subject: 'Immunology', verdict: 'solid', before: [{ topic: 'Basic biology of cells', why: 'w', covered: 'cell biology' }, { topic: 'Chemistry', why: 'w', covered: 'Made up' }, { topic: 'Statistics', why: 'w', covered: '' }], options: [] }
  const id = core.api.find('Immunology', 'some'); await expect.poll(() => core.api.search(id).state).toBe('done')
  expect(asked.prompt).toContain('Cell Biology'); const s = core.api.search(id); expect(s.unmet).toEqual(['Chemistry', 'Statistics']); expect(s.found!.before[0].covered).toBe('Cell Biology'); expect(s.found!.before[1]).not.toHaveProperty('covered')
  core.api.know('Basic biology of cells', false); expect(core.api.search(id).unmet).toHaveLength(3)
})
test('one lesson can move to another week and back', () => {
  const { id, items } = course(); core.api.moveItem(items[2], 3); let c = core.api.course(id)
  expect(c.weeks.map(w => w.items.length)).toEqual([2, 0, 1]); expect(c.weeks[2].items[0].due).toBe('2027-01-31'); core.api.move(id, '2027-02-01'); expect(core.api.course(id).weeks[1].items).toEqual([])
  core.api.moveItem(items[2], 2); expect(core.api.course(id).weeks[1].items[0].title).toBe('Energy'); expect(() => core.api.moveItem(items[2], 7)).toThrow('week')
})
test('Continue goes back to the last lesson, or the one after it when that is done', () => {
  const { items } = course(); expect(core.api.resume()).toBeNull(); core.api.visit(items[0], 0); core.api.setPlace('https://x.edu/v', 754)
  expect(core.api.resume()).toMatchObject({ itemId: items[0], spot: '12:34', fresh: false }); core.api.check(items[0], true); expect(core.api.resume()).toMatchObject({ itemId: items[1], fresh: true, spot: '' }); items.forEach(i => core.api.check(i, true)); expect(core.api.resume()).toBeNull()
})
test('missed questions and forgotten cards gather by topic until they are settled', () => {
  const { id, items } = course(); const row = (points: number) => ({ label: '1', question: 'Why?', yours: '', official: '', verdict: 'part', points, outOf: 10, why: 'Square it.' })
  core.db.run(`insert into works(item_id, state, sent, result, points, out_of) values(?,'graded',5,?,1,2)`, items[2], JSON.stringify({ rows: [row(10), row(4)], unread: '', summary: '', review: [items[1]], keyed: 'official' }))
  const f = core.api.saveFact({ courseId: id, itemId: items[0], kind: 'ask', front: '<p>Q</p>', back: 'A', quote: '', spot: '' }); expect(core.api.weak()).toHaveLength(1); core.db.run('update cards set lapses=3, interval=2, state=2')
  const w = core.api.weak(); expect(w).toHaveLength(1); expect(w[0]).toMatchObject({ week: 1, title: 'Topic 1', questions: [{ key: `${items[2]}:5:1`, from: 'Energy' }], cards: [{ id: f, front: 'Q', lapses: 3 }] }); expect(w[0].lessons.map(l => l.title)).toEqual(['Membranes', 'Cells'])
  core.api.clear(w[0].questions[0].key, true); core.db.run('update cards set interval=30'); expect(core.api.weak()).toEqual([]); core.api.clear(w[0].questions[0].key, false); expect(core.api.weak()).toHaveLength(1)
})
test('the map draws connections, suggests neighbors and never overlaps', async () => {
  const { id, items } = course(); await core.settleIn(); expect(core.api.course(id).shelf).toBe('Biology and nature'); core.api.shelveCourse(id, 'Chemistry'); const { id: b } = core.api.addBook({ title: 'Kites', author: '', year: 0, pages: 0, shelf: 'Physics and astronomy', topics: [] })
  core.api.saveNote(items[0], `<p><a href="#/book/${b}">Kites</a></p>`); const a = core.api.atlas()
  expect(a.ties).toEqual([{ a: `course:${id}`, b: `book:${b}`, why: 'You linked these in your notes', own: true }]); expect(a.near.map(n => n.shelf)).toContain('Mathematics'); expect(a.near.map(n => n.shelf)).not.toContain('Chemistry')
  const many = Array.from({ length: 70 }, (_, i) => ({ key: i < 7 ? `shelf:s${i}` : `book:${i}`, kind: i < 7 ? 'shelf' as const : 'book' as const, id: i, title: 't', shelf: `s${i % 7}`, note: '' })), p = place(many, [{ a: 'book:9', b: 'book:20' }]).dots
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(Math.abs(p[i].x - p[j].x) >= WIDE || Math.abs(p[i].y - p[j].y) >= TALL, `${i} ${j}`).toBe(true)
})
test('search reaches everything, and thoughts can be put where they belong', () => {
  const { id, items } = course(); core.api.saveNote(items[0], '<p>osmosis here</p>'); core.api.savePage(id, 1, '<p>Osmosis moves water</p>'); core.api.think('Look up osmosis'); core.api.wish('Osmosis engineering'); core.api.saveFact({ courseId: id, itemId: null, kind: 'ask', front: 'What is osmosis?', back: 'x', quote: '', spot: '' })
  expect(core.api.seek('osmosis').map(h => h.kind).sort()).toEqual(['card', 'note', 'page', 'thought', 'wish']); expect(core.api.seek('membr')[0]).toMatchObject({ kind: 'lesson', to: `study/${items[1]}` }); expect(core.api.seek(' ')).toEqual([]); expect(core.api.seek('100%')).toEqual([])
  const t = core.api.thoughts()[0].id; core.api.keepThought(t, `page:${id}:1`); expect(core.api.sheet(id, 1).html).toBe('<p>Osmosis moves water</p><p>Look up osmosis</p>'); expect(core.api.thoughts()).toEqual([])
  const u = core.api.think('<b>Tides'); expect(() => core.api.keepThought(u, 'nowhere')).toThrow(); expect(core.api.thoughts()).toHaveLength(1); core.api.keepThought(u, 'wish'); expect(core.api.wishes()[0].subject).toBe('<b>Tides')
})
test('notes turn into ordinary text files, and only changed ones are written', () => {
  expect(markdown('<h1>A &amp; B</h1><p>One <strong>two</strong> <span data-type="inline-math" data-latex="x^2"></span></p><ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox"><span></span></label><div><p>done</p></div></li></ul><div data-type="callout"><p>Key</p></div><table><tbody><tr><th><p>h|1</p></th><th><p>i</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table><details><summary>More</summary><div data-type="detailsContent"><p>x</p></div></details><pre><code>if a &lt; b\n  c</code></pre>'))
    .toBe('## A & B\n\nOne **two** $x^2$\n\n- a\n   - b\n\n- [x] done\n\n> Key\n\n| h\\|1 | i |\n| --- | --- |\n| 1 | 2 |\n\n**More**\n\nx\n\n```\nif a < b\n  c\n```')
  const { id, items } = course('Cells: A/B'), pic = core.api.addPic(jpg), to = join(dir, 'out'); mkdirSync(to); core.api.saveNote(items[0], `<p>rough</p><img src="/pics/${pic}">`); core.api.savePage(id, 1, '<p>mine</p>'); expect(core.api.copyNow()).toBe(0)
  core.api.setSettings({ copies: to }); expect(core.api.copyNow()).toBe(2); const root = join(to, 'Professor notes'), f = join(root, 'Cells A B', 'Rough notes', 'Week 01 Cells.md')
  expect(readFileSync(f, 'utf8')).toBe(`# Cells\n\nrough\n\n![](../../Pictures/${pic})\n`); expect(existsSync(join(root, 'Pictures', pic))).toBe(true); expect(readdirSync(join(root, 'Cells A B', 'Notebook'))).toEqual(['Week 01 Topic 1.md'])
  writeFileSync(join(root, 'mine.md'), 'keep'); core.api.copyNow(); expect(existsSync(join(root, 'mine.md'))).toBe(true); core.api.setSettings({ copies: join(dir, 'gone') }); expect(() => core.api.copyNow()).toThrow('no longer there'); expect(() => core.api.addPic(new Uint8Array([1, 2]))).toThrow('not a picture')
})
test('an app from before the notebook opens with its books on the read list', () => {
  core.api.addBook({ title: 'Old', author: '', year: 0, pages: 0, shelf: 'General', topics: [] }); core.close(); const old = new DatabaseSync(join(dir, 'professor.db'))
  old.exec('drop table extras; alter table items drop column extra; drop table pages; drop table thoughts; drop table wishes; drop table ideas; drop table cleared; alter table courses drop column shelf; alter table books drop column state; alter table books drop column rating; alter table books drop column raters; pragma user_version=4'); old.close()
  start(); expect(core.api.books()).toMatchObject([{ title: 'Old', state: 'read', raters: 0 }]); expect(core.api.notebook()).toEqual([])
})

test('files a course by the subject in its name', () => {
  expect(['Introduction to Psychology', 'The Physics of Kites', 'Music theory', 'History of Mathematics', 'Bread Baking', 'Data Science'].map(named)).toEqual(['Psychology', 'Physics and astronomy', 'Music', null, null, null])
})
