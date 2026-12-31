import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const link = (l: string, n: number, dir = '/kites/') => `<li><a href="${dir}${l}${n}.pdf">${l === 'hw' ? 'Homework' : l === 'sol' ? 'Homework' : 'Reading'} ${n}${l === 'sol' ? ' Solutions' : ''}</a></li>`
export const WEB: Record<string, string> = {
  'https://kites.example.edu/kites/': `<html><title>The Physics of Kites</title><body><main><h1>The Physics of Kites</h1><p>Grading: homework 60%, final exam 40%.</p><ul>${[1, 2, 3].map(n => `<li><a href="https://www.youtube.com/watch?v=kitelectur${n}">Lecture ${n}: Lift ${n}</a></li>${n === 2 ? '<li><a href="/kites/chapter2">Reading 2</a></li>' : link('reading', n)}${link('hw', n)}${link('sol', n)}`).join('')}<li><a href="/kites/final.pdf">Final Exam</a></li><li><a href="/kites/final-solutions.pdf">Final Exam Solutions</a></li></ul></main></body></html>`,
  'https://www.youtube.com/watch?v=kitestory01': `<html><title>The Man Who Flew a Kite - YouTube</title><script>var x={"videoDetails":{"videoId":"kitestory01","title":"The Man Who Flew a Kite","lengthSeconds":"1260","shortDescription":"How lift was \\"found\\"","author":"Wind Stories"}}</script></html>`,
  'https://www.youtube.com/watch?v=kitestory02': `<html><script>var x={"videoDetails":{"title":"The Tail Problem","lengthSeconds":"840","shortDescription":"","author":"Wind Stories"}}</script></html>`,
  'https://history.example.org/lift': `<html><head><title>The long argument over lift | Example History</title><meta property="og:title" content="The long argument over lift"></head><body style="font:18px Georgia;margin:40px"><article><h1>The long argument over lift</h1><p>${'For a century nobody agreed on why wings work. '.repeat(60)}</p></article></body></html>`,
  'https://history.example.org/tails': `<html><title>Why kites have tails</title><body><p>Short.</p></body></html>`,
  'https://oyc.yale.edu/courses': '<html><title>Courses</title><a href="/astronomy/astr-160">Astrophysics</a></html>',
}
const film = `<html><title>Film</title><body style="margin:0;background:#123;color:#fff"><p>Film</p><video></video><script>const v=document.querySelector('video');let t=+new URL(ORIGINAL).searchParams.get('start');Object.defineProperty(v,'duration',{value:3000});Object.defineProperty(v,'currentTime',{get:()=>t,set:x=>{t=x}});v.play=()=>Promise.resolve()</script></body></html>`
const chapter = '<html><title>Chapter 2</title><body style="font:18px Georgia;margin:40px"><h1>Drag</h1><p id="one">A longer tail adds drag and keeps the kite steady.</p><p><a id="more" href="/kites/reading3.pdf">Read more</a></p></body></html>'
export function pdf(name: string, pages = 3) {
  const objs: string[] = [], kids = Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(' ')
  objs[1] = '<</Type/Catalog/Pages 2 0 R>>'; objs[2] = `<</Type/Pages/Kids[${kids}]/Count ${pages}>>`; objs[3] = '<</Type/Font/Subtype/Type1/BaseFont/Times-Roman>>'
  for (let i = 0; i < pages; i++) { const body = `BT /F1 22 Tf 72 700 Td (${name}, page ${i + 1}) Tj /F1 14 Tf 0 -40 Td (The line pulls the kite into the wind at an angle.) Tj 0 -20 Td (That angle turns moving air into lift.) Tj ET`; objs[4 + i * 2] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`; objs[5 + i * 2] = `<</Length ${body.length}>>stream\n${body}\nendstream` }
  let out = '%PDF-1.4\n'
  const at: number[] = []
  for (let i = 1; i < objs.length; i++) { at[i] = out.length; out += `${i} 0 obj${objs[i]}endobj\n` }
  const x = out.length
  return out + `xref\n0 ${objs.length}\n0000000000 65535 f \n${at.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`
}
const PROPOSAL = { subject: 'Kites', verdict: 'solid', note: 'One complete course exists.', before: [{ topic: 'High school physics', why: 'The course uses forces from the first week.' }], nearby: [], options: [{ title: 'The Physics of Kites', school: 'Example University', teacher: 'A. Flyer', year: '2020', basis: 'full', level: 'Introductory', why: 'It has lectures, homework and a final, all with answers.', missing: ['A midterm'], weeks: 3, sources: [{ url: 'https://kites.example.edu/kites/', title: 'The Physics of Kites', publisher: 'Example University', role: 'main', cost: 'free', use: 'Everything' }, { url: 'https://gone.example.edu/', title: 'Gone', publisher: 'Nobody', role: 'video', cost: 'free', use: 'Nothing' }], books: [{ title: 'Kites', author: 'B. Wind', cost: 'paid', url: '' }] }] }

const STORIES = { weeks: [{ week: 1, picks: [{ url: 'https://youtu.be/kitestory01', title: 'x', by: 'x', why: 'It follows the first person to measure lift, the idea behind Lecture 1.' }, { url: 'https://history.example.org/lift', title: 'x', by: 'Example History', why: 'It tells how two camps fought over the cause of lift.' }, { url: 'https://history.example.org/gone', title: 'Gone story', by: 'x', why: '' }, { url: 'https://history.example.org/tails', title: 'x', by: 'Example History', why: 'It explains where the tail came from.' }] }, { week: 2, picks: [{ url: 'https://www.youtube.com/watch?v=kitestory02', title: 'x', by: 'x', why: 'It shows how the tail was worked out.' }, { url: 'https://www.youtube.com/watch?v=kitestory01', title: 'Again', by: 'x', why: '' }] }, { week: 9, picks: [] }] }

const flat = (c: any): string => typeof c === 'string' ? c : c.map((b: any) => b.type === 'text' ? b.text : `[${b.type}]`).join('\n')
const graded = (t: string) => ({ rows: [{ label: '1', question: 'What gives a kite lift?', yours: 'Turning moving air', official: 'The kite turns moving air downward', check: 'Same idea.', verdict: 'full', points: 10, outOf: 10, why: '' }, { label: '2', question: 'Find the lift at \\(v = 4\\)', yours: '\\(L = 8\\)', official: '\\(L = 16\\)', check: 'The speed was not squared.', verdict: 'part', points: 6, outOf: 10, why: 'The speed has to be squared.' }], unread: '', summary: 'You have the idea of lift. Work on the lift formula.', review: [...t.matchAll(/^(\d+) \| Lecture 1$/gm)].map(m => +m[1]) })
const written = { intro: 'Answer both questions.', questions: [{ text: 'Why does a longer tail steady a kite?', points: 10, answer: 'It adds drag behind the kite.', from: 'Reading 2' }, { text: 'Write the lift formula.', points: 10, answer: '\\[L = \\frac{1}{2} \\rho v^2 S C_L\\]', from: 'Lecture 2' }] }
const COVER = Buffer.from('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', 'base64')
export const LIBRARY = [{ key: '/works/OL1W', title: 'The Wind and the Kite', author_name: ['B. Wind'], first_publish_year: 1998, cover_i: 77, ratings_average: 4.3, ratings_count: 210, number_of_pages_median: 240, ddc: ['629.13'], subject: ['Kites', 'Aerodynamics', 'New York Times bestseller'] }, { key: '/works/OL2W', title: 'Wind', author_name: ['C. Gale'], first_publish_year: 2004, ddc: ['551.518'] }]
const shelved = (t: string) => ({ shelf: 'Physics and astronomy', topics: ['Aerodynamics', 'Lift and drag'], about: 'It explains how kites fly.', courses: [...t.matchAll(/^(\d+) \| The Physics of Kites \|/gm)].map(m => ({ id: +m[1], why: 'Both explain lift and drag' })), books: [{ id: 9999, why: 'Made up' }] })
const checked = (t: string) => ({ missed: [{ what: 'What the tail does', lesson: +(t.match(/^Lesson (\d+):/m)?.[1] ?? 0) }], wrong: [{ quote: 'Lift comes from the tail', why: 'Your notes say it comes from turning air.', lesson: 0 }] })
const NEXT = { courses: [{ subject: 'Aerodynamics', kind: 'deeper', why: 'It explains lift with the math behind it.' }, { subject: 'Sailmaking', kind: 'applied', why: 'It uses the same shapes to catch wind.' }], books: [{ title: 'The Wind and the Kite', author: 'B. Wind', why: 'It covers how kites are built.' }, { title: 'A Book That Does Not Exist', author: 'Nobody', why: '' }] }
const reply = (keys: object, t: string) => 'missed' in keys ? checked(t) : 'courses' in keys && !('shelf' in keys) ? NEXT : 'shelf' in keys ? shelved(t) : 'rows' in keys ? graded(t) : 'questions' in keys ? written : schedule(t)
const schedule = (prompt: string) => {
  const ids = new Map([...prompt.matchAll(/^(a\d+) \| [^|]+ \| (.+)$/gm)].map(m => [m[2], m[1]]))
  const id = (t: string) => ids.get(t) ?? 'missing'
  return { groups: [{ name: 'Homework', percent: 60 }, { name: 'Final exam', percent: 40 }], weighed: 'published', note: '', weeks: [1, 2, 3].map(n => ({ title: `Lift, part ${n}`, aim: 'Explain why a kite stays up.', items: [
    { kind: 'watch', title: `Lecture ${n}`, refs: [id(`Lecture ${n}: Lift ${n}`)], keys: [], group: '', minutes: 50 }, { kind: 'read', title: '', refs: [id(`Reading ${n}`)], keys: [], group: '', minutes: 60 }, { kind: 'watch', title: 'Invented lecture', refs: ['z99'], keys: [], group: '', minutes: 50 },
    { kind: 'homework', title: `Homework ${n}`, refs: [id(`Homework ${n}`), id(`Homework ${n} Solutions`)], keys: [], group: 'Homework', minutes: 120 },
    ...(n === 2 ? [{ kind: 'practice', title: 'Extra practice', refs: [], keys: [], group: '', minutes: 30 }] : []), ...(n === 3 ? [{ kind: 'exam', title: 'Final exam', refs: [id('Final Exam')], keys: [id('Final Exam Solutions')], group: 'Final exam', minutes: 90 }] : [])] })) }
}

export async function start() {
  const calls: any[] = []
  let pulled = false
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x')
    if (url.pathname === '/web') { const u = url.searchParams.get('u')!; if (u.startsWith('https://covers.openlibrary.org/')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(COVER) } if (u.startsWith('https://openlibrary.org/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(u.includes('/search.json') ? { docs: /nothing|Exist/.test(u) ? [] : LIBRARY } : { description: { value: 'How a kite stays in the air, told by someone who builds them.' } })) } if (/\.pdf$/.test(u)) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(pdf(u.split('/').pop()!)) } const html = u.includes('/embed/') ? film.replace('ORIGINAL', JSON.stringify(u)) : u.endsWith('/chapter2') ? chapter : WEB[u]; res.writeHead(html ? 200 : 404, { 'content-type': 'text/html' }); return res.end(html ?? '') }
    if (url.pathname === '/api/tags') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ models: pulled ? [{ name: 'inkling-2-mini:latest' }] : [] })) }
    if (url.pathname === '/api/pull') { for (const completed of [1e9, 10e9, 19e9]) res.write(JSON.stringify({ status: 'pulling', total: 19e9, completed }) + '\n'); pulled = true; return res.end(JSON.stringify({ status: 'success' }) + '\n') }
    if (url.pathname === '/api/chat') { let raw = ''; req.on('data', d => raw += d).on('end', () => { const b = JSON.parse(raw), n = b.messages.length; calls.push(b); const say = (message: object) => res.end(JSON.stringify({ message, done: true, done_reason: 'stop' }) + '\n'), use = (name: string, args: object) => say({ content: '', tool_calls: [{ function: { name, arguments: args } }] }); if (b.format) return say({ content: JSON.stringify('options' in b.format.properties ? PROPOSAL : reply(b.format.properties, b.messages.at(-1).content)) }); if (n === 2) return use('web_search', { query: 'kites' }); if (n === 4) return use('check_pages', { urls: ['https://kites.example.edu/kites/'] }); say({ content: 'READY' }) }); return }
    if (req.headers.authorization !== 'Bearer good') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid API key' } })) }
    if (url.pathname === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"input_tokens":4000}') }
    if (url.pathname.startsWith('/v1/models/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: 'claude-opus-5-6', type: 'model', display_name: 'Claude Opus 5.6', created_at: '2026-01-01T00:00:00Z' })) }
    let raw = ''
    req.on('data', d => raw += d).on('end', () => {
      const b = JSON.parse(raw)
      calls.push(b)
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      const say = (blocks: any[], stop: string) => {
        send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } })
        blocks.forEach((x, index) => {
          if (x.type === 'text') { send('content_block_start', { index, content_block: { type: 'text', text: '' } }); for (const t of x.text.match(/[\s\S]{1,400}/g) ?? []) send('content_block_delta', { index, delta: { type: 'text_delta', text: t } }) }
          else if (/tool_use$/.test(x.type)) { send('content_block_start', { index, content_block: { ...x, input: {} } }); send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(x.input) } }) }
          else send('content_block_start', { index, content_block: x })
          send('content_block_stop', { index })
        })
        send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1000, server_tool_use: { web_search_requests: 1 } } })
        send('message_stop', {})
        res.end()
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const subject = JSON.stringify(b.messages[0].content)
      setTimeout(() => {
        if (b.output_config?.format) return say([{ type: 'text', text: JSON.stringify(reply(b.output_config.format.schema.properties, flat(b.messages[0].content))) }], 'end_turn')
        if (/refuse me/.test(subject)) return say([{ type: 'text', text: '' }], 'refusal')
        const turns = b.messages.length
        const extra = b.tools?.some((t: any) => t.input_schema?.properties?.weeks)
        if (turns === 1) return say([{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'kite physics course' } }, { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] }], 'pause_turn')
        if (turns === 2) return say([{ type: 'tool_use', id: 'toolu_1', name: 'check_pages', input: { urls: extra ? ['https://youtu.be/kitestory01', 'https://history.example.org/lift', 'https://history.example.org/gone'] : ['https://kites.example.edu/kites/', 'https://gone.example.edu/'] } }], 'tool_use')
        say([{ type: 'tool_use', id: 'toolu_2', name: 'propose', input: extra ? STORIES : PROPOSAL }], 'tool_use')
      }, /slow/.test(subject) ? 4000 : 150)
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls, stop: () => { server.closeAllConnections(); server.close() } }
}
