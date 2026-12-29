import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { claude, type Meter } from '../core/claude.ts'
import { Core } from '../core/core.ts'
import type { Tools } from '../core/work.ts'
import { start as fake } from '../scripts/fake.ts'

const tools: Tools = { pdf: async () => ({ text: '', pages: 1 }), photo: async b => b, words: async () => '' }
let dir = '', core: Core, now = new Date(2027, 0, 31, 12).getTime(), meter: Meter, server: Server | null = null
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'professor-')); now = new Date(2027, 0, 31, 12).getTime(); core = new Core(dir, m => { meter = m; return { research: () => new Promise(() => {}), write: async () => ({}) } }, () => {}, tools, () => now) })
afterEach(() => { try { core.close() } catch {} server?.closeAllConnections(); server?.close(); server = null; rmSync(dir, { recursive: true }) })
const ask = (m: Meter, url: string, signal = new AbortController().signal) => claude('good', m, url).write({ system: 's', prompt: 'p', schema: { type: 'object', properties: { groups: {} } }, onLength: () => {}, signal })

test('the limit starts at ten dollars, counts work under way, and starts over each month', () => {
  core.api.find('Kites', 'new'); expect(meter.room()).toBe(10)
  const end = meter.start(4, () => 1); expect(meter.room()).toBe(6); end(2.5); end(2.5); expect(meter.room()).toBe(7.5); expect(core.api.spent().month).toBe(2.5)
  now = new Date(2027, 1, 1, 0, 1).getTime(); expect(meter.room()).toBe(10); expect(core.api.spent()).toEqual({ total: 2.5, month: 0 })
  core.api.setSettings({ limit: 3 }); expect(meter.room()).toBe(3)
})
test('quitting in the middle still counts what was spent', () => {
  core.api.find('Kites', 'new'); meter.start(4, () => 1.25); core.close()
  core = new Core(dir, m => { meter = m; return { research: () => new Promise(() => {}), write: async () => ({}) } }, () => {}, tools, () => now); expect(core.api.spent().month).toBe(1.25)
})
test('nothing is sent when it could go over, and a reply is kept short enough to fit', async () => {
  const f = await fake(); core.api.find('Kites', 'new')
  try {
    core.api.setSettings({ limit: 0.5 }); await expect(ask(meter, f.url)).rejects.toThrow('monthly limit'); expect(f.calls).toHaveLength(0)
    core.api.setSettings({ limit: 0.7 }); await ask(meter, f.url); expect(f.calls[0].max_tokens).toBeLessThan(35000); expect(f.calls[0].max_tokens * 20 / 1e6).toBeLessThan(0.7)
    expect(core.api.spent().month).toBeCloseTo(0.034, 3)
  } finally { f.stop() }
})
test('stopping a reply half way counts its cost, and a refused request costs nothing', async () => {
  core.api.find('Kites', 'new'); let mode = 'hang'
  server = createServer((req, res) => { req.resume(); if (mode === 'bad') { res.writeHead(400, { 'content-type': 'application/json' }); return res.end('{"type":"error","error":{"type":"invalid_request_error","message":"no"}}') } res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('event: message_start\ndata: {"type":"message_start","message":{"id":"m","type":"message","role":"assistant","model":"claude-opus-5-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":1000,"output_tokens":1}}}\n\n') })
  await new Promise<void>(r => server!.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, c = new AbortController()
  setTimeout(() => c.abort(), 120); await expect(ask(meter, url, c.signal)).rejects.toThrow('Stopped'); const cost = core.api.spent().month; expect(cost).toBeGreaterThan(0); expect(cost).toBeLessThan(0.05); expect(meter.room()).toBeCloseTo(10 - cost)
  mode = 'bad'; await expect(ask(meter, url)).rejects.toThrow(); expect(core.api.spent().month).toBe(cost)
})
test('a course is not set up until everything it expects is known', async () => {
  const id = core.api.find('Quantum', 'new'), want = { hours: 6, weeks: 0, starts: '2027-02-01' }
  core.db.run(`update searches set state='done', found=? where id=?`, JSON.stringify({ subject: 'Quantum', verdict: 'solid', note: '', nearby: [], before: [{ topic: 'Calculus', why: '' }, { topic: 'Mechanics', why: '' }], options: [{ title: 'Q', school: '', level: '', missing: [], weeks: 1, sources: [], materials: [], outline: '', books: [] }] }), id)
  expect(core.api.search(id).unmet).toEqual(['Calculus', 'Mechanics']); await expect(core.api.enroll(id, 0, want)).rejects.toThrow('Learn these first: Calculus, Mechanics')
  core.api.know('Calculus', true); expect(core.api.search(id).unmet).toEqual(['Mechanics'])
  const c = core.db.run(`insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values('Physics I',?,'[]','suggested','','2027-01-11',6,'[]','{}',1)`, JSON.stringify({ subject: 'mechanics' })), item = core.db.run(`insert into items(course_id, week, position, kind, title, refs, keys, grp, minutes, made, due) values(?,1,0,'read','R','[]','[]','',60,0,'2027-01-17')`, c)
  expect(core.api.search(id).unmet).toEqual(['Mechanics']); core.api.check(item, true); expect(core.api.search(id).unmet).toEqual([])
  await expect(core.api.enroll(id, 0, want)).rejects.toThrow('No syllabus'); core.api.know('Calculus', false); expect(core.api.search(id).unmet).toEqual(['Calculus'])
})
