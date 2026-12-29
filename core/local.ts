import type { Brain, Part } from './claude.ts'
import { flat, get, type Get } from './net.ts'
import { catalog, shelves } from './sources.ts'

export const LOCAL = 'inkling-2-mini:latest'
export const HOST = 'http://127.0.0.1:11434'
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
export type LocalState = 'ready' | 'missing' | 'off'
const CTX = 49152, ROOM = 110_000

export async function localState(f: Fetch, host = HOST): Promise<LocalState> {
  try {
    const r = await f(host + '/api/tags', { signal: AbortSignal.timeout(3000) })
    if (!r.ok) return 'off'
    return ((await r.json() as { models?: { name: string }[] }).models ?? []).some(m => m.name === LOCAL) ? 'ready' : 'missing'
  } catch { return 'off' }
}
async function lines(r: Response, on: (j: any) => void) {
  let buf = ''
  const take = (l: string) => { if (!l.trim()) return; const j = JSON.parse(l); if (j.error) throw new Error(`The model on this Mac stopped: ${String(j.error).slice(0, 200)}`); on(j) }
  const reader = r.body!.getReader(), dec = new TextDecoder()
  for (;;) { const { done, value } = await reader.read(); buf += done ? dec.decode() : dec.decode(value, { stream: true }); const all = buf.split('\n'); buf = done ? '' : all.pop()!; all.forEach(take); if (done) break }
}
export async function fetchModel(f: Fetch, onFar: (percent: number) => void, signal: AbortSignal, host = HOST) {
  const r = await f(host + '/api/pull', { method: 'POST', body: JSON.stringify({ model: LOCAL, stream: true }), signal })
  if (!r.ok || !r.body) throw new Error('Ollama could not download the model. Try again.')
  let ok = false
  await lines(r, j => { if (j.status === 'success') ok = true; if (j.total > 1e9) onFar(Math.floor(100 * (j.completed ?? 0) / j.total)) })
  if (!ok) throw new Error('The download stopped before it finished. Start it again to continue from where it was.')
}

const parse = (t: string) => { try { return JSON.parse(t) } catch { try { return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)) } catch { throw new Error('The model sent an answer that could not be read. Try again.') } } }
const tool = (name: string, description: string, properties: Record<string, unknown>) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties) } } })
interface Message { role: string; content: string; tool_calls?: { function: { name: string; arguments?: Record<string, unknown> } }[]; tool_name?: string; images?: string[] }

const FILLER = /^(the|and|for|with|from|how|what|course|courses|class|lecture|lectures|free|open|online|introduction|introductory|university|college|textbook|textbooks|book|video|videos|homework|problem|sets|solutions|answers|exam|exams|syllabus|opencourseware|mit|yale|openstax|pdf|learn|learning|beginner|beginners)$/
export async function freeSearch(q: string, g: Get = get): Promise<string> {
  const all = q.toLowerCase().replace(/\bsite:\S+/g, ' ').split(/[^\p{L}\p{N}+#]+/u).filter(Boolean), words = all.filter(w => w.length > 2 && !FILLER.test(w)), ask = words.join(' ') || q, stems = words.map(w => w.slice(0, Math.max(4, w.length - 3)))
  const near = (t: string) => stems.filter(w => t.toLowerCase().includes(w)).length
  const json = async (url: string): Promise<any> => { try { const p = await g(url); return p.html ? JSON.parse(p.html) : null } catch { return null } }
  const wiki = async (host: string, name: string) => { const found = ((await json(`https://${host}/w/api.php?` + new URLSearchParams({ action: 'query', list: 'search', srsearch: ask, format: 'json', srlimit: '20' })))?.query?.search ?? []) as { title: string }[]; return [...new Set(found.map(x => x.title.split('/')[0]))].filter(t => near(t)).slice(0, 4).map(t => ({ title: t, about: name, url: `https://${host}/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}` })) }
  const [mit, shelf, books, ...wikis] = await Promise.all([catalog(ask, undefined, g).catch(() => []), shelves(undefined, g).catch(() => []), json('https://open.umn.edu/opentextbooks/textbooks.json?' + new URLSearchParams({ q: ask })), wiki('en.wikiversity.org', 'Wikiversity'), wiki('en.wikibooks.org', 'Wikibooks')])
  const open = ((books?.data ?? []) as { title: string; description?: string; url?: string }[]).filter(b => b.url).map(b => ({ title: b.title, about: `Open textbook: ${flat(b.description ?? '').slice(0, 140)}`, url: b.url! })), rank = <T extends { title: string }>(l: T[]) => l.map(x => ({ x, n: near(x.title) })).sort((a, b) => b.n - a.n)
  const rows = [...mit.slice(0, 8), ...rank(shelf).filter(r => r.n).slice(0, 6).map(r => r.x), ...rank(open).slice(0, 6).map(r => r.x), ...wikis.flat()]
  return rows.map(r => `${r.title} | ${r.about} | ${r.url}`).join('\n') || 'Nothing was found. Try fewer or broader words.'
}
export const webSearch = (f: Fetch, key: string) => async (q: string): Promise<string> => {
  const r = await f('https://ollama.com/api/web_search', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: q, max_results: 8 }), signal: AbortSignal.timeout(30000) })
  if (r.status === 401 || r.status === 403) throw new Error('Ollama refused your search key. Check it in Settings.')
  if (r.status === 429) throw new Error('Your Ollama account has used up its searches for now. Try again later, or remove the search key in Settings.')
  if (!r.ok) return 'The search failed. Try different words.'
  return ((await r.json() as { results?: { title: string; url: string; content: string }[] }).results ?? []).map(x => `${x.title} | ${x.content.replace(/\s+/g, ' ').slice(0, 200)} | ${x.url}`).join('\n') || 'Nothing was found.'
}

export function flatten(parts: Part[]): { text: string; images: string[] } {
  const texts = parts.filter(p => p.kind !== 'image').length, each = Math.floor(ROOM / Math.max(1, texts)), size = (p: Part) => p.kind === 'image' ? 0 : p.text.length
  const spare = parts.reduce((n, p) => n + (p.kind === 'image' ? 0 : Math.max(0, each - size(p))), 0), long = parts.filter(p => size(p) > each).length, cap = each + Math.floor(spare / Math.max(1, long)), images: string[] = []
  const text = parts.map(p => {
    if (p.kind === 'image') { images.push(p.data); return `[${p.title} is attached as picture ${images.length}]` }
    const body = p.text ? p.text.slice(0, cap) : '[This is a scanned file that cannot be read here]'
    return p.title ? `${p.title}\n"""\n${body}\n"""` : body
  }).join('\n\n')
  return { text, images }
}

export function local(f: Fetch, search: (q: string) => Promise<string>, host = HOST): Brain {
  const chat = async (messages: Message[], extra: Record<string, unknown>, signal: AbortSignal, predict: number, onLength?: (n: number) => void): Promise<Message> => {
    let r: Response
    try { r = await f(host + '/api/chat', { method: 'POST', signal, body: JSON.stringify({ model: LOCAL, messages, stream: true, options: { num_ctx: CTX, num_predict: predict }, ...extra }) }) } catch (e) { if (signal.aborted) throw new Error('Stopped.'); throw new Error('Ollama is not running on this Mac. Open it from Settings, then try again.', { cause: e }) }
    if (r.status === 404) throw new Error('The model is not on this Mac yet. Download it in Settings.')
    if (!r.ok || !r.body) throw new Error(`The model on this Mac returned an error: ${(await r.text()).slice(0, 200)}`)
    const m: Message = { role: 'assistant', content: '' }, calls: Message['tool_calls'] = []
    let cut = false
    try { await lines(r, j => { if (j.message?.content) { m.content += j.message.content; onLength?.(m.content.length) } if (j.message?.tool_calls) calls.push(...j.message.tool_calls); if (j.done_reason === 'length') cut = true }) } catch (e) { if (signal.aborted) throw new Error('Stopped.'); throw e }
    if (cut && !calls.length) throw new Error('The answer was cut off. Try again.')
    if (calls.length) m.tool_calls = calls
    return m
  }
  return {
    async research(o) {
      const tools = [tool('web_search', 'Search for courses, textbooks and guides. Returns titles and addresses.', { query: { type: 'string' } }), tool('check_pages', 'Open up to 8 web pages and list the lectures, readings, homework, answer keys and exams actually found on each. Give the main page of a course, a textbook, or a YouTube playlist.', { urls: { type: 'array', items: { type: 'string' } } })]
      const messages: Message[] = [{ role: 'system', content: o.system + '\n\nIn this run there is no propose tool. When your research is finished, reply with the single word READY and you will be asked for the result.' }, { role: 'user', content: o.prompt }]
      let left = o.searches, checked = 0, nudged = false
      for (let i = 0; i < 18; i++) {
        const m = await chat(messages, { tools }, o.signal, 9000)
        messages.push(m)
        if (!m.tool_calls) { if (checked || nudged) break; nudged = true; messages.push({ role: 'user', content: 'You have not opened any page yet. Search, then call check_pages on the pages you want to use.' }); continue }
        for (const c of m.tool_calls) {
          const { query, urls } = c.function.arguments ?? {}
          let out = 'That tool call was not valid.'
          if (c.function.name === 'web_search' && typeof query === 'string') { if (left-- > 0) { o.onSearch(query); out = await search(query) } else out = 'No searches left. Use what you have found.' }
          else if (c.function.name === 'check_pages' && Array.isArray(urls)) { checked++; out = (await o.check(urls.filter((u): u is string => typeof u === 'string').slice(0, 8))).slice(0, 14000) }
          messages.push({ role: 'tool', tool_name: c.function.name, content: out })
        }
      }
      messages.push({ role: 'user', content: 'Give the finished result now, as JSON in the required form. Use only addresses that check_pages opened.' })
      return parse((await chat(messages, { format: o.propose.schema }, o.signal, 9000)).content)
    },
    async write(o) {
      const { text, images } = flatten(o.parts ?? [])
      const m = await chat([{ role: 'system', content: o.system + '\n\nReply with JSON only.' }, { role: 'user', content: [text, o.prompt].filter(Boolean).join('\n\n'), ...(images.length ? { images } : {}) }], { format: o.schema }, o.signal, 20000, o.onLength)
      return parse(m.content)
    },
  }
}
