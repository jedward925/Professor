import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Brain, Write } from '../core/claude.ts'
import { Core } from '../core/core.ts'
import { flatten, freeSearch, local } from '../core/local.ts'
import { useFetch } from '../core/net.ts'
import { rich } from '../core/rich.ts'
import { plain, type Tools } from '../core/work.ts'

const tools: Tools = { pdf: async () => ({ text: 'The answer is 4. '.repeat(20), pages: 1 }), photo: async b => b, words: async () => 'typed in Word' }
const noon = new Date(2027, 0, 13, 12).getTime(), jpg = new Uint8Array([0xff, 0xd8, 1])
let dir = '', core: Core, now = noon, sent: Write[] = [], answer: (w: Write) => unknown = () => ({})
const brain: Brain = { research: async () => ({}), write: async w => { sent.push(w); return answer(w) } }
const row = (verdict: string, points: number, outOf = 10) => ({ label: '1', question: 'Q', yours: 'a', official: 'b', check: '', verdict, points, outOf, why: 'w' })
beforeEach(() => { now = noon; sent = []; dir = mkdtempSync(join(tmpdir(), 'professor-')); core = new Core(dir, () => brain, () => {}, tools, () => now); useFetch(async () => new Response('%PDF-1.4 x', { headers: { 'content-type': 'application/pdf' } })) })
afterEach(() => { core.close(); rmSync(dir, { recursive: true }) })
const item = (course: number, kind: string, title: string, o: { refs?: string[]; keys?: string[]; group?: string; made?: boolean } = {}) => core.db.run('insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due) values(?,1,(select count(*) from items),?,?,?,?,?,60,?,?)', course, kind, title, JSON.stringify(o.refs ?? ['a1']), JSON.stringify(o.keys ?? ['a2']), o.group ?? 'Homework', +!!o.made, '2027-01-17')
const course = () => core.db.run(`insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values('Bio',?,?,'suggested','','2027-01-11',6,?,?,1)`, JSON.stringify({ subject: 'Bio', before: [], option: { school: 'X', level: 'Introductory', sources: [], books: [] } }), JSON.stringify([{ name: 'Homework', percent: 60 }, { name: 'Exams', percent: 40 }]), JSON.stringify([{ n: 1, title: 'W', aim: 'Explain cells.', starts: '2027-01-11' }]), JSON.stringify({ a1: { id: 'a1', kind: 'homework', title: 'Set 1', url: 'https://x.edu/hw1.pdf', keyed: false, source: 0 }, a2: { id: 'a2', kind: 'answers', title: 'Answers 1', url: 'https://x.edu/sol1.pdf', keyed: true, source: 0 } }))
const settled = async (id: number) => { for (let i = 0; i < 200 && core.api.lesson(id).busy; i++) await new Promise(r => setTimeout(r, 5)) }

test('a suggested grade counts only once confirmed, and the learner has the last word', async () => {
  const c = course(), id = item(c, 'homework', 'Set 1'), read = item(c, 'read', 'Cells', { group: '', keys: [] })
  expect(() => core.api.turnIn(id, true)).toThrow('nothing to turn in')
  core.api.saveWork(id, '<p>4</p>'); await core.api.addFile(id, 'page.jpg', jpg)
  answer = () => ({ rows: [row('full', 3), row('part', 6.3), row('none', 9)], unread: '', summary: 'S', review: [read, id, 999] })
  core.api.turnIn(id, true); expect(core.api.lesson(id).busy).toBe('grading'); await settled(id)
  const l = core.api.lesson(id)
  expect(l.item.done).toBe(now); expect(l.work!.state).toBe('in'); expect(l.work!.result!.keyed).toBe('official'); expect(l.work!.result!.rows.map(r => r.points)).toEqual([10, 6.5, 0]); expect(l.lessons).toEqual([{ id: read, title: 'Cells' }])
  expect(sent[0].parts!.map(p => p.kind)).toEqual(['text', 'pdf', 'text', 'pdf', 'text', 'text', 'image'])
  expect(core.api.course(c).standing.score).toBeNull(); expect(core.api.waiting()).toHaveLength(1)
  core.api.confirm(id, [10, 8, 99]); const w = core.api.lesson(id).work!
  expect([w.state, w.points, w.outOf]).toEqual(['graded', 28, 30]); expect(core.api.course(c).scores[id]).toEqual({ state: 'graded', percent: 93 }); expect(core.api.waiting()).toEqual([])
  expect(() => core.api.check(id, false)).toThrow('Do it again')
  core.api.reopen(id); expect(core.api.lesson(id)).toMatchObject({ keys: [], held: 1, item: { done: 0 }, work: { state: 'draft', html: '<p>4</p>', result: null, points: null } })
})
test('work can be scored without any AI, and a failed suggestion leaves that open', async () => {
  const c = course(), id = item(c, 'homework', 'Set 1'), exam = item(c, 'exam', 'Exam', { group: 'Exams' }); item(c, 'homework', 'Set 2')
  core.api.saveWork(id, '<p>4</p>'); answer = () => { throw new Error('Claude is busy') }
  core.api.turnIn(id, true); await settled(id); expect(core.api.lesson(id).work).toMatchObject({ state: 'in', error: 'Claude is busy' })
  expect(() => core.api.score(id, 5, 4)).toThrow(); expect(() => core.api.score(id, NaN, 4)).toThrow()
  core.api.score(id, 8, 10); expect(core.api.course(c).standing.score).toBe(80)
  core.api.saveWork(exam, '<p>x</p>'); core.api.turnIn(exam, false); core.api.score(exam, 5, 10)
  expect(core.api.course(c).standing).toMatchObject({ score: expect.closeTo(68), groups: [{ graded: 1, total: 2 }, { graded: 1, total: 1 }] })
})
test('stopping a grade keeps the work turned in', async () => {
  const id = item(course(), 'homework', 'Set 1'); core.api.saveWork(id, '<p>4</p>')
  let go = () => {}; answer = () => new Promise(r => { go = () => r({ rows: [row('full', 1)] }) })
  core.api.turnIn(id, true); await new Promise(r => setTimeout(r, 30)); core.api.stopWork(id); go(); await settled(id)
  expect(core.api.lesson(id).work).toMatchObject({ state: 'in', result: null, error: '' })
})
test('an assignment is written only where none exists, and hides its answers', async () => {
  const c = course(), id = item(c, 'practice', 'Practice', { refs: [], keys: [], made: true, group: '' }), real = item(c, 'homework', 'Set 1')
  await expect(core.api.write(real)).rejects.toThrow('real assignment')
  answer = () => ({ intro: '', questions: [{ text: '2+2?', points: 5, answer: '4', from: '' }, { text: '', points: 1, answer: 'x', from: '' }] })
  await core.api.write(id); const l = core.api.lesson(id)
  expect(l.paper!.questions).toEqual([{ text: '2+2?', points: 5, answer: '', from: '' }]); expect(l.held).toBe(1)
  core.api.saveWork(id, '<p>4</p>'); answer = () => ({ rows: [row('full', 5, 5)] }); core.api.turnIn(id, true); await settled(id)
  expect(core.api.lesson(id).paper!.questions[0].answer).toBe('4'); expect(core.api.lesson(id).work!.result!.keyed).toBe('written')
})
test('an exam clock says once that time is up and never blocks turning in', () => {
  const id = item(course(), 'exam', 'Midterm', { group: 'Exams' }); core.api.begin(id, 90); expect(core.timeUp()).toBeNull()
  now += 91 * 60000; expect(core.timeUp()!.body).toContain('Midterm'); expect(core.timeUp()).toBeNull()
  core.api.saveWork(id, '<p>late</p>'); core.api.turnIn(id, false); expect(core.api.lesson(id).work!.state).toBe('in')
})
test('files that cannot be read are refused or named', async () => {
  const id = item(course(), 'project', 'Bake', { group: 'Homework' })
  await expect(core.api.addFile(id, 'a.exe', jpg)).rejects.toThrow('.exe'); await expect(core.api.addFile(id, 'a.pdf', new Uint8Array())).rejects.toThrow('empty')
  await core.api.addFile(id, 'loaf.mov', jpg); await core.api.addFile(id, 'log.docx', jpg); const h = await core.works.handed(core.works.get(id)!)
  expect(h.notes[0]).toContain('loaf.mov'); expect(h.parts).toEqual([{ kind: 'text', title: 'log.docx', text: 'typed in Word' }])
})
test('courses saved by the last version open with their notes', () => {
  core.close(); const old = new DatabaseSync(join(dir, 'professor.db')); old.exec('drop table extras; alter table items drop column extra; drop table pages; drop table thoughts; drop table wishes; drop table ideas; drop table cleared; alter table courses drop column shelf; drop table learned; drop table books; drop table works; drop table papers; pragma user_version=2'); old.close()
  core = new Core(dir, () => brain, () => {}, tools, () => now); expect(core.api.waiting()).toEqual([])
})
test('math and code survive both ways', () => {
  expect(rich('Find \\(x<2\\)\n\n<b>no</b>')).toContain('data-latex="x&lt;2"'); expect(rich('<b>no</b>')).not.toContain('<b>')
  expect(plain('<p>so <span data-type="inline-math" data-latex="x^2"></span></p><p>end</p>')).toBe('so \\(x^2\\)\nend')
})
test('the free model searches, opens pages, and shares its room between long files', async () => {
  const replies = [{ tool_calls: [{ function: { name: 'web_search', arguments: { query: 'bees' } } }] }, { tool_calls: [{ function: { name: 'check_pages', arguments: { urls: ['https://a.edu/'] } } }] }, { content: 'READY' }, { content: '{"ok":1}' }], asked: string[] = [], bodies: any[] = []
  const f = async (_: string, i?: RequestInit) => { bodies.push(JSON.parse(String(i!.body))); const m = JSON.stringify({ message: replies.shift(), done: true }) + '\n'; return new Response(new ReadableStream({ start(c) { const b = new TextEncoder().encode(m); c.enqueue(b.slice(0, 9)); c.enqueue(b.slice(9)); c.close() } })) }
  const out = await local(f, async q => { asked.push(q); return 'A | https://a.edu/' }).research({ system: '', prompt: '', check: async u => { asked.push(...u); return 'ok' }, propose: { description: '', schema: { type: 'object' } }, searches: 3, onSearch: () => {}, signal: new AbortController().signal })
  expect(out).toEqual({ ok: 1 }); expect(asked).toEqual(['bees', 'https://a.edu/']); expect(bodies.at(-1).format).toEqual({ type: 'object' })
  await expect(local(async () => { throw new Error('x') }, async () => '').write({ system: '', prompt: '', schema: {}, onLength: () => {}, signal: new AbortController().signal })).rejects.toThrow('Ollama is not running')
  const part = (n: number) => ({ kind: 'text' as const, title: '', text: 'x'.repeat(n) }); expect(flatten([part(10), part(300_000)]).text.length).toBeGreaterThan(105_000); expect(flatten([part(200_000), part(200_000)]).text.length).toBeLessThan(111_000)
})
test('the free search survives a catalog that is down', async () => {
  const g = async (url: string) => ({ url, state: 'open' as const, type: 'json', html: url.includes('open.umn.edu') ? JSON.stringify({ data: [{ title: 'Bees', description: '<p>All about bees</p>', url: 'https://open.umn.edu/1' }] }) : url.includes('wikibooks') ? JSON.stringify({ query: { search: [{ title: 'Bee keeping/Hive', snippet: 'a <b>hive</b>' }] } }) : 'broken' })
  const r = await freeSearch('free course on keeping bees', g); expect(r).toContain('Bees | Open textbook: All about bees | https://open.umn.edu/1'); expect(r).toContain('Bee keeping | Wikibooks | https://en.wikibooks.org/wiki/Bee_keeping')
})
