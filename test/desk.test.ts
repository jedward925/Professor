import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Core } from '../core/core.ts'
import type { Tools } from '../core/work.ts'
import { V1 } from '../core/db.ts'
import { useFetch } from '../core/net.ts'
import { open, videoId } from '../core/open.ts'

const tools: Tools = { pdf: async () => ({ text: '', pages: 1 }), photo: async b => b, words: async () => '' }
const DAY = 86400000, noon = new Date(2027, 0, 13, 12).getTime()
let dir = '', core: Core, now = noon
const start = () => { core = new Core(dir, () => { throw new Error('none') }, () => {}, tools, () => now) }
beforeEach(() => { now = noon; dir = mkdtempSync(join(tmpdir(), 'professor-')); start() })
afterEach(() => { core.close(); rmSync(dir, { recursive: true }) })
const course = (title = 'Bio') => {
  const id = core.db.run(`insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values(?,'{}','[]','suggested','','2027-01-11',6,?,?,1)`, title, JSON.stringify([{ n: 1, title: 'W', aim: 'Explain cells.', starts: '2027-01-11' }]), JSON.stringify({ a1: { id: 'a1', title: 'Problem set', url: 'https://a.edu/1' }, a2: { id: 'a2', title: 'Solutions', url: 'https://a.edu/2' } }))
  const items = ['Cells', 'Membranes'].map((t, i) => core.db.run(`insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due) values(?,1,?,'homework',?,'["a1"]',?,'',60,0,'2027-01-17')`, id, i, t, i ? '["a1"]' : '["a2"]'))
  return { id, items }
}
const card = (courseId: number, front: string, back = 'A', kind: 'ask' | 'fill' = 'ask', id?: number) => core.api.saveFact({ id, courseId, itemId: null, kind, front, back, quote: '', spot: '' })

test('a card comes back later the better it is known, and undo puts it back', () => {
  const c = course(); card(c.id, '<p>Q</p>')
  const s = core.api.study(), before = s.next!.card
  expect(s.next!.previews).toMatchObject({ 1: expect.any(String), 4: expect.any(String) })
  core.api.answer(before.id, 4, 1000)
  expect(core.api.counts()).toEqual({ fresh: 0, learning: 0, review: 0 })
  expect(core.api.undo()).toBe(before.id); expect(core.api.study().next!.card).toEqual(before)
  core.api.answer(before.id, 4, 1000)
  now += 60 * DAY; expect(core.api.counts().review).toBe(1)
  const long = core.api.study().next!; core.api.answer(long.card.id, 3, 1000); const good = core.db.get('select interval from cards').interval
  core.api.undo(); core.api.answer(long.card.id, 1, 1000)
  expect(good).toBeGreaterThan(0); expect(core.api.counts().learning).toBe(1); expect(core.api.study().next!.card.lapses).toBe(1)
})
test('only so many new cards arrive each day', () => {
  const c = course(); core.api.setSettings({ newPerDay: 2 })
  for (let i = 0; i < 5; i++) card(c.id, `Q${i}`)
  expect(core.api.counts().fresh).toBe(2)
  core.api.answer(core.api.study().next!.card.id, 4, 1); expect(core.api.counts().fresh).toBe(1)
  now += DAY; expect(core.api.counts().fresh).toBe(2)
})
test('fill in the blank makes one card per blank and keeps progress on an edit', () => {
  const c = course(), id = card(c.id, '<p>{{c1::Mitochondria}} make {{c2::ATP}}</p>', '', 'fill')
  expect(core.db.all('select ord from cards order by ord').map(r => r.ord)).toEqual([1, 2])
  const first = core.api.study().next!; expect(first.card.ord).toBe(1); core.api.answer(first.card.id, 4, 1)
  expect(core.api.counts().fresh).toBe(0)
  card(c.id, '<p>{{c1::Mitochondria}} make energy</p>', '', 'fill', id)
  expect(core.db.all('select ord, reps from cards')).toEqual([{ ord: 1, reps: 1 }])
  expect(() => card(c.id, '<p>Nothing hidden</p>', '', 'fill')).toThrow('Hide'); expect(() => card(c.id, '', 'x')).toThrow('front'); expect(() => card(c.id, 'Q', '')).toThrow('answer')
})
test('braces inside a formula never break a blank', () => {
  const c = course(); card(c.id, '<p>{{c1::<span data-type="inline-math" data-latex="\\frac{a}{\\sqrt{b}}"></span>}} is it</p>', '', 'fill')
  const f = core.api.facts({})[0]; expect(f.front).toContain('\\sqrt{b} }'); expect(f.front.match(/\}\}/g)).toHaveLength(1)
  expect(core.api.facts({ q: 'sqrt' })).toHaveLength(1); expect(core.api.facts({ q: '100%' })).toHaveLength(0)
})
test('cards and notes of a course that was left stay out of sight', () => {
  const c = course(); card(c.id, 'Q'); core.api.saveNote(c.items[0], '<p>Membranes leak</p>')
  core.api.drop(c.id, true); expect([core.api.counts().fresh, core.api.facts({}).length, core.api.notes('').length, core.api.study().next]).toEqual([0, 0, 0, null])
  core.api.drop(c.id, false); expect(core.api.counts().fresh).toBe(1)
})
test('a note belongs to its lesson, and answers stay shut until it is done', () => {
  const c = course(); core.api.saveNote(c.items[0], '<p>One</p>'); core.api.saveNote(c.items[0], '<p>Two &amp; <b>three</b></p>'); core.api.saveNote(c.items[1], '')
  expect(core.api.notes('').map(n => [n.title, n.html, n.week])).toEqual([['Cells', '<p>Two &amp; <b>three</b></p>', 1]])
  expect(core.api.notes('& thr')).toHaveLength(1); expect(core.api.notes('one')).toHaveLength(0)
  let l = core.api.lesson(c.items[0]); expect(l).toMatchObject({ aim: 'Explain cells.', held: 1, keys: [], inside: false, before: 0, after: c.items[1] })
  core.api.check(c.items[0], true); l = core.api.lesson(c.items[0]); expect([l.held, l.keys.map(k => k.title)]).toEqual([0, ['Solutions']])
  expect(core.api.lesson(c.items[1])).toMatchObject({ held: 0, inside: true, before: c.items[0], after: 0 })
})
test('highlights and places are remembered', () => {
  const m = { url: 'https://a.edu/1', page: 2, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.01 }], quote: 'q', color: 'green' as const }, id = core.api.addMark(m)
  expect(core.api.marks(m.url)).toEqual([{ ...m, id }]); core.api.dropMark(id); expect(core.api.marks(m.url)).toEqual([])
  core.api.setPlace(m.url, 0.4, 7); core.api.setPlace(m.url, NaN); expect(core.api.place(m.url)).toEqual({ spot: 0.4, page: 7 }); expect(core.api.place('x')).toBeNull()
})
test('one reminder a day, only when something is left', () => {
  const at = (h: number) => new Date(2027, 0, 13, h).getTime()
  now = at(19); expect(core.reminder()).toBeNull()
  now = at(17) + DAY; const c = course(); card(c.id, 'Q'); expect(core.reminder()).toBeNull()
  now = at(19) + DAY; expect(core.reminder()).toEqual({ title: '2 things left this week', body: 'Next: Cells, Membranes. 1 card to review.' }); expect(core.reminder()).toBeNull()
  now = at(19) + 6 * DAY; expect(core.reminder()!.title).toBe('2 things to catch up on')
  for (const i of c.items) core.api.check(i, true)
  now += DAY; expect(core.reminder()!.title).toBe('1 card to review')
  core.api.setSettings({ remind: false }); now += DAY; expect(core.reminder()).toBeNull()
})
test('links open as a video, a file or a page', async () => {
  expect(['https://www.youtube.com/watch?v=abcdefghijk&t=5', 'https://youtu.be/abcdefghijk', 'https://www.youtube.com/embed/abcdefghijk?x', 'https://www.youtube.com/playlist?list=PL1', 'https://a.edu/watch?v=abcdefghijk'].map(videoId)).toEqual(['abcdefghijk', 'abcdefghijk', 'abcdefghijk', '', ''])
  let hits = 0
  const ocw = 'https://ocw.mit.edu/courses/x/resources/'
  useFetch(async url => { hits++; const html = (b: string) => new Response(b, { headers: { 'content-type': 'text/html' } }); return url.includes('yale') ? html('<a href="https://www.youtube.com/yale">Yale</a><iframe width="560" src="https://www.youtube.com/embed/gzibwdsl_SI?si=x"></iframe>') : url.endsWith('lec1/') ? html('<a href="https://www.youtube.com/embed/abcdefghijk">Play</a>') : url.endsWith('ps1/') ? html('<a href="/courses/x/ps1.pdf">Download</a>') : url.endsWith('.pdf') && !url.includes('fake') ? new Response('%PDF-1.4 x') : html('<p>hello</p>') })
  expect(await open(core.files, ocw + 'lec1/')).toEqual({ kind: 'video', url: ocw + 'lec1/', id: 'abcdefghijk' })
  const p = await open(core.files, ocw + 'ps1/'); expect(p).toMatchObject({ kind: 'pdf', url: 'https://ocw.mit.edu/courses/x/ps1.pdf' })
  expect(await open(core.files, 'https://oyc.yale.edu/history/hist-210/lecture-4')).toMatchObject({ kind: 'video', id: 'gzibwdsl_SI' })
  const was = hits; await open(core.files, 'https://ocw.mit.edu/courses/x/ps1.pdf'); expect(hits).toBe(was); expect(readdirSync(core.files)).toHaveLength(1)
  expect(await open(core.files, 'https://a.edu/fake.pdf')).toEqual({ kind: 'page', url: 'https://a.edu/fake.pdf' }); expect((await open(core.files, 'https://a.edu/ch1')).kind).toBe('page')
  await expect(open(core.files, 'file:///etc/passwd')).rejects.toThrow('cannot be opened')
})
test('courses saved by the first version still open', () => {
  core.close(); rmSync(join(dir, 'professor.db')); const old = new DatabaseSync(join(dir, 'professor.db')); old.exec(V1); old.exec(`pragma user_version=1; insert into settings values('theme','"dark"')`); old.close()
  start(); expect(core.settings()).toMatchObject({ theme: 'dark', newPerDay: 20 }); course(); expect(core.api.notes('')).toEqual([])
})
