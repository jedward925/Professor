import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Brain } from '../core/claude.ts'
import { cost } from '../core/claude.ts'
import { Core } from '../core/core.ts'
import type { Tools } from '../core/work.ts'
import { settle } from '../core/finder.ts'
import { anchors, safeUrl, text, type Page } from '../core/net.ts'
import { arrange } from '../core/plan.ts'
import { kindOf } from '../core/sort.ts'
import { look } from '../core/sources.ts'
import type { Look, Material } from '../core/types.ts'

test('only ordinary web addresses are opened', () => {
  expect(safeUrl('http://a.edu/x#y')).toBe('https://a.edu/x')
  for (const u of ['file:///etc/passwd', 'https://localhost/', 'https://127.0.0.1/', 'https://10.0.0.4/', 'https://[::1]/', 'https://printer.local/', 'https://a.edu:8443/', 'https://u:p@a.edu/', 'javascript:alert(1)', 'nonsense']) expect(safeUrl(u), u).toBe('')
})
test('materials are sorted by what they are', () => {
  const k = (l: string, u = 'https://a.edu/f.pdf') => { const r = kindOf(l, u); return r.kind + (r.keyed ? '+' : '') }
  expect(k('Problem Set 3')).toBe('homework'); expect(k('Problem Set 3 Solutions')).toBe('answers'); expect(k('Midterm Exam 1 and Solutions')).toBe('exam+'); expect(k('Midterm 1 Solutions')).toBe('examAnswers')
  expect(k('Final', 'https://a.edu/final-key.pdf')).toBe('examAnswers'); expect(k('Key Events in Evolution', 'https://a.edu/lecture-17')).not.toBe('answers'); expect(k('Many-time key (22 min.)', 'https://c.org/lecture/x')).toBe('video')
  expect(k('Solution of the Harmonic Oscillator', 'https://a.edu/notes.pdf')).toBe('reading'); expect(k('Term paper')).toBe('project'); expect(k('x', 'https://www.youtube.com/watch?v=abcdefghijk')).toBe('video')
})
test('page text and links', () => {
  expect(text('<p>A &amp; B</p><script>no</script><p>C</p>')).toBe('A & B\nC')
  expect(anchors('<p>Lecture 4: Tides</p><a href="/v/4">Watch now</a>', 'https://a.edu/')[0]).toMatchObject({ url: 'https://a.edu/v/4', near: 'Lecture 4: Tides' })
})
const web = (pages: Record<string, string>) => async (url: string): Promise<Page> => pages[url] ? { url, state: 'open', html: pages[url], type: 'text/html' } : { url, state: 'dead', html: '', type: '' }
test('a course page and the pages under it are read', async () => {
  const l = await look('https://one.edu/bio/', undefined, web({ 'https://one.edu/bio/': '<title>Bio</title><a href="/bio/lecture-1">Cells</a><a href="/bio/exam-1">Midterm Exam</a><a href="/bio/lost">Homework 9</a><a href="/news/">News</a>', 'https://one.edu/bio/lecture-1': '<title>x</title><video></video>', 'https://one.edu/bio/exam-1': '<a href="/f/mid.pdf">Midterm Exam and Solutions [PDF]</a>' }))
  expect(l.materials.map(m => [m.kind, m.title, m.keyed])).toEqual([['video', 'Cells', false], ['exam', 'Midterm Exam and Solutions', true]])
})
test('missing pages are reported as gone', async () => { expect((await look('https://none.edu/a', undefined, web({}))).state).toBe('dead') })

const page = (url: string, state: Look['state'], materials: Look['materials'] = []): Look => ({ url, state, title: 'T', materials, outline: '', clipped: false })
test('sources that are gone never reach the learner', async () => {
  const f = await settle({ subject: 'X', verdict: 'solid', options: [{ title: 'A', sources: [{ url: 'https://a.edu/' }, { url: 'https://b.edu/' }, { url: 'http://192.168.1.1/' }] }, { title: 'B', sources: [{ url: 'https://b.edu/' }] }] }, async u => page(u, u.includes('b.edu') ? 'dead' : 'open', [{ kind: 'video', title: 'v', url: 'https://a.edu/v', keyed: false }]))
  expect(f.options.map(o => [o.title, o.sources.map(s => s.url), o.counts.video])).toEqual([['A', ['https://a.edu/'], 1]])
  expect((await settle({ verdict: 'solid', options: 'junk' }, async u => page(u, 'open'))).verdict).toBe('thin')
})

const mats: Material[] = [['a1', 'video'], ['a2', 'homework'], ['a3', 'answers'], ['a4', 'exam'], ['a5', 'examAnswers'], ['a6', 'reading']].map(([id, kind]) => ({ id, kind: kind as Material['kind'], title: id, url: `https://a.edu/${id}`, source: 0, keyed: id === 'a4' }))
test('a syllabus only uses real materials and hides answers', () => {
  const p = arrange({ weighed: 'published', groups: [{ name: 'HW', percent: 30 }, { name: 'Attendance', percent: 10 }, { name: 'Exams', percent: 50 }], weeks: [
    { title: 'One', items: [{ kind: 'watch', title: 'L', refs: ['a1'] }, { kind: 'watch', title: 'Fake', refs: ['z9'] }, { kind: 'read', title: 'Nothing', refs: [] }, { kind: 'homework', title: 'H', refs: ['a2', 'a3'], group: 'HW', minutes: 60 }, { kind: 'homework', title: 'Again', refs: ['a2'], group: 'HW' }] },
    { title: 'Empty', items: [] }, { title: 'Two', items: [{ kind: 'exam', title: 'E', refs: ['a4'], keys: ['a5'], group: 'Exams' }, { kind: 'homework', title: 'New', refs: [], group: 'HW' }] }] }, mats, '2027-02-22')
  expect(p.weeks.map(w => [w.n, w.title, w.starts, w.items.map(i => i.title)])).toEqual([[1, 'One', '2027-02-22', ['L', 'H']], [2, 'Two', '2027-03-01', ['E', 'New']]])
  const [l, h, e, n] = p.weeks.flatMap(w => w.items)
  expect(l.made).toBe(false); expect(h.refs).toEqual(['a2']); expect(h.keys).toEqual(['a3']); expect(e.keys.sort()).toEqual(['a4', 'a5']); expect(n.made).toBe(true); expect(h.due).toBe('2027-02-28')
  expect(p.groups).toEqual([{ name: 'HW', percent: 38 }, { name: 'Exams', percent: 62 }])
})
test('cost counts tokens, cache and searches', () => { expect(cost({ input_tokens: 1e6, output_tokens: 1e5, cache_read_input_tokens: 1e6, server_tool_use: { web_search_requests: 10 } })).toBeCloseTo(6.3) })

const tools: Tools = { pdf: async () => ({ text: '', pages: 1 }), photo: async b => b, words: async () => '' }
let dir = '', core: Core, now = new Date(2027, 0, 13, 12).getTime()
const brain: Brain = { research: async () => { throw new Error('none') }, write: async () => ({ weighed: 'suggested', groups: [{ name: 'HW', percent: 100 }], weeks: [1, 2, 3].map(n => ({ title: 'W' + n, items: [{ kind: 'homework', title: 'H' + n, refs: ['a' + n], keys: [], group: 'HW', minutes: 60 }] })) }) }
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'professor-')); core = new Core(dir, () => brain, () => {}, tools, () => now) })
afterEach(() => { core.close(); rmSync(dir, { recursive: true }) })
const seed = () => core.db.run(`insert into searches(subject, level, state, found, made) values('X','new','done',?,1)`, JSON.stringify({ subject: 'X', verdict: 'solid', note: '', before: [], nearby: [], options: [{ title: 'Course', school: 'S', sources: [], books: [], missing: [], weeks: 3, outline: '', materials: [1, 2, 3].map(n => ({ id: 'a' + n, kind: 'homework', title: 'H' + n, url: `https://a.edu/${n}`, source: 0, keyed: false })) }] }))

test('a course is due by week, can be shifted, and can be left and rejoined', async () => {
  const id = await core.api.enroll(seed(), 0, { hours: 5, weeks: 0, starts: '2027-01-04' })
  let t = core.api.today()
  expect([t.late.map(d => d.item.title), t.week.map(d => d.item.title)]).toEqual([['H1'], ['H2']])
  core.api.check(t.late[0].item.id, true)
  core.api.move(id, '2027-01-25')
  expect(core.api.course(id).weeks.map(w => [w.starts, w.items[0].due])).toEqual([['2027-01-04', '2027-01-10'], ['2027-01-25', '2027-01-31'], ['2027-02-01', '2027-02-07']])
  t = core.api.today(); expect([t.late, t.week]).toEqual([[], []])
  expect(core.api.courses()[0]).toMatchObject({ done: 1, total: 3, next: 'H2', share: { percent: 100 } })
  core.api.drop(id, true); expect(core.api.courses()).toEqual([]); core.api.drop(id, false); expect(core.api.courses()).toHaveLength(1)
  await expect(core.api.enroll(seed(), 0, { hours: 5, weeks: 0, starts: 'soon' })).rejects.toThrow('start date')
})
test('a failed search says why, and an interrupted one is marked', async () => {
  const id = core.db.run(`insert into searches(subject, level, state, made) values('Y','new','running',1)`)
  core.close(); core = new Core(dir, () => brain, () => {}, tools, () => now)
  expect(core.api.search(id)).toMatchObject({ state: 'failed', error: expect.stringContaining('closed') })
  core.backup(); core.backup(); expect(readdirSync(join(dir, 'backups'))).toHaveLength(1)
})
