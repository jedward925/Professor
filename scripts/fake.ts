import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const link = (l: string, n: number, dir = '/kites/') => `<li><a href="${dir}${l}${n}.pdf">${l === 'hw' ? 'Homework' : l === 'sol' ? 'Homework' : 'Reading'} ${n}${l === 'sol' ? ' Solutions' : ''}</a></li>`
export const WEB: Record<string, string> = {
  'https://kites.example.edu/kites/': `<html><title>The Physics of Kites</title><body><main><h1>The Physics of Kites</h1><p>Grading: homework 60%, final exam 40%.</p><ul>${[1, 2, 3].map(n => `<li><a href="https://www.youtube.com/watch?v=kitelectur${n}">Lecture ${n}: Lift ${n}</a></li>${link('reading', n)}${link('hw', n)}${link('sol', n)}`).join('')}<li><a href="/kites/final.pdf">Final Exam</a></li><li><a href="/kites/final-solutions.pdf">Final Exam Solutions</a></li></ul></main></body></html>`,
  'https://oyc.yale.edu/courses': '<html><title>Courses</title><a href="/astronomy/astr-160">Astrophysics</a></html>',
}
const PROPOSAL = { subject: 'Kites', verdict: 'solid', note: 'One complete course exists.', before: [{ topic: 'High school physics', why: 'The course uses forces from the first week.' }], nearby: [], options: [{ title: 'The Physics of Kites', school: 'Example University', teacher: 'A. Flyer', year: '2020', basis: 'full', level: 'Introductory', why: 'It has lectures, homework and a final, all with answers.', missing: ['A midterm'], weeks: 3, sources: [{ url: 'https://kites.example.edu/kites/', title: 'The Physics of Kites', publisher: 'Example University', role: 'main', cost: 'free', use: 'Everything' }, { url: 'https://gone.example.edu/', title: 'Gone', publisher: 'Nobody', role: 'video', cost: 'free', use: 'Nothing' }], books: [{ title: 'Kites', author: 'B. Wind', cost: 'paid', url: '' }] }] }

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
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x')
    if (url.pathname === '/web') { const html = WEB[url.searchParams.get('u')!]; res.writeHead(html ? 200 : 404, { 'content-type': 'text/html' }); return res.end(html ?? '') }
    if (req.headers.authorization !== 'Bearer good') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid API key' } })) }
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
        if (b.output_config?.format) return say([{ type: 'text', text: JSON.stringify(schedule(b.messages[0].content)) }], 'end_turn')
        if (/refuse me/.test(subject)) return say([{ type: 'text', text: '' }], 'refusal')
        const turns = b.messages.length
        if (turns === 1) return say([{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'kite physics course' } }, { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] }], 'pause_turn')
        if (turns === 2) return say([{ type: 'tool_use', id: 'toolu_1', name: 'check_pages', input: { urls: ['https://kites.example.edu/kites/', 'https://gone.example.edu/'] } }], 'tool_use')
        say([{ type: 'tool_use', id: 'toolu_2', name: 'propose', input: PROPOSAL }], 'tool_use')
      }, /slow/.test(subject) ? 4000 : 150)
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls, stop: () => { server.closeAllConnections(); server.close() } }
}
