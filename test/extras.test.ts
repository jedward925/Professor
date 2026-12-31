import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Research } from '../core/claude.ts'
import { Core } from '../core/core.ts'
import { peek, settled } from '../core/extras.ts'
import { useFetch } from '../core/net.ts'
import type { Tools } from '../core/work.ts'

const tools: Tools = { pdf: async () => ({ text: '', pages: 1 }), photo: async b => b, words: async () => '' }
const film = (title: string, author: string, s: number) => `<script>{"title":"wrong","videoDetails":{"videoId":"x","title":${JSON.stringify(title)},"lengthSeconds":"${s}","shortDescription":"One\\ntwo","author":${JSON.stringify(author)}}}</script>`
const SITE: Record<string, string> = { 'https://www.youtube.com/watch?v=storystory1': film('A "Quoted" Story', 'Veritasium', 2039), 'https://www.youtube.com/watch?v=lecturelec1': film('L', 'U', 60), 'https://www.youtube.com/watch?v=closedclose': '<title> - YouTube</title>', 'https://q.org/a': `<title>A tale | Q</title><meta content="A tale &amp; more" property="og:title"><meta property="og:site_name" content="Quanta"><article>${'word '.repeat(2300)}</article>`, 'https://q.org/b': '<title>B</title>', 'https://q.org/c': '<title>C</title>', 'https://q.org/lost': '<title>Page not found | Q</title>' }
let dir = '', core: Core, asked: Research[] = [], answer: (o: Research) => unknown
beforeEach(() => {
  asked = []
  useFetch(async u => { const h = SITE[u], r = new Response(h ?? '', { status: h ? 200 : u.includes('oembed') ? 400 : 404, headers: { 'content-type': 'text/html' } }); Object.defineProperty(r, 'url', { value: u === 'https://q.org/moved' ? 'https://q.org/' : u }); return r })
  dir = mkdtempSync(join(tmpdir(), 'professor-')); core = new Core(dir, () => ({ research: async o => { asked.push(o); return answer(o) }, write: async () => ({}) }), () => {}, tools)
})
afterEach(() => { core.close(); rmSync(dir, { recursive: true }) })
const course = () => {
  const id = core.db.run(`insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values('Evolution',?,'[]','suggested','','2027-01-11',6,?,?,1)`, JSON.stringify({ subject: 'Evolution', before: [], option: { title: 'Evolution', school: '', level: 'Introductory', sources: [], books: [] } }), JSON.stringify([1, 2, 3].map(n => ({ n, title: `Topic ${n}`, aim: `Aim ${n}`, starts: '2027-01-11' }))), JSON.stringify({ a1: { id: 'a1', kind: 'video', title: 'V', url: 'https://www.youtube.com/watch?v=lecturelec1', source: 0, keyed: false } }))
  const items = [1, 2].map(w => core.db.run(`insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due) values(?,?,?,'watch',?,'["a1"]','[]','',60,0,'2027-01-17')`, id, w, w, `Lesson ${w}`))
  return { id, items }
}
const done = (id: number) => expect.poll(() => core.api.course(id).extra.busy).toBe(false)
const pick = (url: string) => ({ url, title: 'T', by: 'B', why: 'W' })

test('reads what a video or article really is', async () => {
  expect(settled('https://youtu.be/storystory1?t=4')).toBe('https://www.youtube.com/watch?v=storystory1')
  expect(await peek('https://youtu.be/storystory1')).toMatchObject({ state: 'open', kind: 'watch', title: 'A "Quoted" Story', by: 'Veritasium', minutes: 34, about: 'One two' })
  expect(await peek('https://q.org/a')).toMatchObject({ state: 'open', kind: 'read', title: 'A tale & more', by: 'Quanta', minutes: 10 })
  for (const u of ['https://www.youtube.com/watch?v=closedclose', 'https://www.youtube.com/@veritasium', 'https://q.org/lost', 'https://q.org/none', 'https://q.org/moved', 'http://localhost/x']) expect((await peek(u)).state, u).toBe('dead')
})
test('supplements stay out of progress, grades and what is due, and spares fill in', async () => {
  const { id, items } = course(), before = core.api.course(id)
  answer = () => ({ weeks: [{ week: 1, picks: ['https://youtu.be/storystory1', 'https://q.org/a', 'https://q.org/none', 'https://q.org/b'].map(pick) }, { week: 2, picks: [pick('https://youtu.be/lecturelec1'), pick('https://q.org/a')] }, { week: 7, picks: [pick('https://q.org/c')] }] })
  core.api.supplement(id); expect(core.api.course(id).extra.busy).toBe(true); await done(id)
  expect(asked[0].prompt).toContain('Week 1: Topic 1'); expect(asked[0].prompt).not.toContain('Week 3'); expect(asked[0].searches).toBe(6)
  let c = core.api.course(id); expect(c.extras[1].map(x => x.title)).toEqual(['A "Quoted" Story', 'A tale & more']); expect(c.extras[2]).toBeUndefined(); expect(c.extra).toMatchObject({ error: '', bare: [2] })
  expect([c.weeks, c.share, c.standing]).toEqual([before.weeks, before.share, before.standing]); expect(core.api.courses()[0].total).toBe(2); expect(core.api.lesson(items[1]).after).toBe(0)
  const x = c.extras[1][0]; expect(core.api.lesson(x.id)).toMatchObject({ before: 0, after: 0, item: { extra: true }, parts: [{ url: 'https://www.youtube.com/watch?v=storystory1' }] })
  core.api.saveNote(x.id, '<p>story</p>'); expect(core.api.sheet(id, 1).rough).toMatchObject([{ itemId: x.id }])
  core.api.dropExtra(x.id, true); expect(core.api.course(id).extras[1].map(e => e.title)).toEqual(['A tale & more', 'B']); expect(core.api.sheet(id, 1).rough).toHaveLength(1)
  expect(core.api.seek('Quoted').filter(h => h.kind === 'lesson')).toEqual([]); core.api.dropExtra(x.id, false); expect(core.api.course(id).extras[1][0].id).toBe(x.id); expect(core.api.seek('Quoted')).toHaveLength(1)
  core.api.dropExtra(items[0], true); expect(core.api.course(id).weeks[0].items).toHaveLength(1)
  items.forEach(i => core.api.check(i, true)); expect(core.api.course(id).finished).not.toBe('')
  answer = () => ({ weeks: [{ week: 1, picks: [pick('https://q.org/c')] }, { week: 2, picks: [pick('https://q.org/b')] }] }); core.api.supplement(id); await done(id)
  expect(asked[1].prompt).toContain('https://q.org/b'); expect(asked[1].prompt).not.toContain('Week 1:'); expect(core.api.course(id)).toMatchObject({ extra: { bare: [2], error: expect.stringContaining('Nothing found') } })
  answer = () => ({ weeks: [{ week: 2, picks: [pick('https://q.org/c')] }] }); core.api.supplement(id); await done(id); expect(core.api.course(id).extra).toMatchObject({ bare: [], error: '' }); expect(() => core.api.supplement(id)).toThrow('Every week')
})
test('a failed or stopped search changes nothing', async () => {
  const { id } = course(); answer = () => { throw new Error('Claude is busy') }; core.api.supplement(id); await done(id); expect(core.api.course(id)).toMatchObject({ extras: {}, extra: { error: 'Claude is busy' } })
  let go = (_: unknown) => {}; answer = () => new Promise(r => { go = r }); core.api.supplement(id); await expect.poll(() => asked.length).toBe(2); core.api.stopSupplement(id); go({ weeks: [{ week: 1, picks: [pick('https://q.org/a')] }] }); await done(id); expect(core.api.course(id).extras).toEqual({})
})
