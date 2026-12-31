import Anthropic from '@anthropic-ai/sdk'
import type { BetaMessageStream } from '@anthropic-ai/sdk/lib/BetaMessageStream'

export const MODEL = 'claude-opus-5-6'
const PRICE = { in: 4, out: 20, read: 0.2, write: 5, search: 0.01 }
type Json = Record<string, unknown>

export const COUNTS = 'Open up to 8 web pages and list the lectures, readings, homework, answer keys and exams actually found on each. Give the main page of a course, a textbook, or a YouTube playlist.'
export interface Research { system: string; about?: string; prompt: string; check: (urls: string[]) => Promise<string>; propose: { description: string; schema: Json }; searches: number; onSearch: (query: string) => void; signal: AbortSignal }
export interface Write { system: string; prompt: string; schema: Json; parts?: Part[]; small?: boolean; least?: number; onLength: (chars: number) => void; signal: AbortSignal }
export type Part = { kind: 'text'; title: string; text: string } | { kind: 'pdf'; title: string; data: string; text: string } | { kind: 'image'; title: string; data: string; media: 'image/jpeg' | 'image/png' }
export interface Meter { room(): number; start(worst: number, far: () => number): (dollars: number) => void }
export interface Brain { research(o: Research): Promise<unknown>; write(o: Write): Promise<unknown> }

export function explain(e: unknown): Error {
  if (e instanceof Anthropic.APIUserAbortError || (e as Error)?.name === 'AbortError') return new Error('Stopped.')
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new Error('Claude refused your API key. Check it in Settings.')
  if (e instanceof Anthropic.RateLimitError) return new Error('Your Claude account has reached its usage limit. Try again in a few minutes.')
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return new Error('Your Claude account is out of credit. Add some on the Claude Platform website, then try again.')
  if (e instanceof Anthropic.BadRequestError && /web search is not enabled/i.test(e.message)) return new Error('Web search is turned off in your Claude account. Turn it on in the Claude Platform settings, under Capabilities.')
  if (e instanceof Anthropic.APIConnectionError) return new Error('Could not reach Claude. Check your internet connection.')
  if (e instanceof Anthropic.APIError) return new Error(e.status === 529 || (e.status ?? 0) >= 500 ? 'Claude is busy right now. Try again in a few minutes.' : `Claude returned an error: ${e.message.slice(0, 200)}`)
  return e instanceof Error ? e : new Error(String(e))
}

export function cost(u: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; server_tool_use?: { web_search_requests?: number } | null }, model = MODEL): number {
  return (model.startsWith(MODEL) ? 1 : 1.25) * (u.input_tokens * PRICE.in + u.output_tokens * PRICE.out + (u.cache_read_input_tokens ?? 0) * PRICE.read + (u.cache_creation_input_tokens ?? 0) * PRICE.write) / 1e6 + (u.server_tool_use?.web_search_requests ?? 0) * PRICE.search
}

const client = (key: string, baseURL?: string) => new Anthropic({ apiKey: key, authToken: null, baseURL: baseURL ?? 'https://api.anthropic.com' })
export async function testKey(key: string, base?: string) { try { await client(key, base).models.retrieve(MODEL) } catch (e) { throw explain(e) } }

const block = (p: Part): Anthropic.Beta.Messages.BetaContentBlockParam[] => p.kind === 'pdf' ? [{ type: 'document', title: p.title.slice(0, 200), source: { type: 'base64', media_type: 'application/pdf', data: p.data } }]
  : p.kind === 'image' ? [{ type: 'text', text: p.title }, { type: 'image', source: { type: 'base64', media_type: p.media, data: p.data } }] : p.text ? [{ type: 'text', text: p.title ? `${p.title}\n"""\n${p.text}\n"""` : p.text }] : []

export function claude(key: string, meter: Meter, base?: string): Brain {
  const c = client(key, base)
  const size = async (p: Pick<Anthropic.Beta.Messages.MessageCreateParamsStreaming, 'system' | 'messages'>, signal: AbortSignal) => {
    const all = JSON.stringify([p.system, p.messages])
    if (!/"type":"(document|image)"/.test(all)) return Math.ceil(all.length / 3)
    try { return (await c.beta.messages.countTokens({ model: MODEL, system: p.system, messages: p.messages }, { signal })).input_tokens } catch (e) { if (signal.aborted) throw e; return Math.ceil(all.length / 20) }
  }
  const turn = async (p: Omit<Anthropic.Beta.Messages.MessageCreateParamsStreaming, 'model' | 'max_tokens' | 'stream'>, signal: AbortSignal, least: number, extra: number, seen?: (s: BetaMessageStream) => void) => {
    const tokens = await size(p, signal), input = tokens * PRICE.write / 1e6 + extra, room = meter.room()
    if (room < input + least) throw new Error('This would go over your monthly limit for Claude, so nothing more was spent. You can change the limit in Settings.')
    const most = Math.min(64000, Math.floor((room - input) / PRICE.out * 1e6)), worst = input + most * PRICE.out / 1e6, began = Date.now()
    let chars = 0, started = false
    const far = () => Math.min(worst, (tokens * PRICE.write + Math.max(chars / 3, (Date.now() - began) / 1000 * 80) * PRICE.out) / 1e6), end = meter.start(worst, far)
    try { return await ask() } catch (e) { end(e instanceof Anthropic.APIError && e.status || e instanceof Anthropic.APIConnectionError && !started ? 0 : far()); throw e }
    async function ask() {
      const s = c.beta.messages.stream({ ...p, model: MODEL, max_tokens: most, cache_control: { type: 'ephemeral' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
      s.on('streamEvent', e => { started = true; if (e.type === 'content_block_delta') chars += JSON.stringify(e.delta).length })
      seen?.(s)
      const m = await s.finalMessage()
      end(cost(m.usage, m.model))
      if (m.stop_reason === 'refusal') throw new Error('Claude declined to help with this subject.')
      if (m.stop_reason === 'max_tokens') throw new Error('The answer was cut off. Try again.')
      if ((m.stop_reason as string) === 'schema_enforcement_failed') throw new Error('Claude sent an answer that could not be read. Try again.')
      return m
    }
  }
  return {
    async research(o) {
      const tools: Anthropic.Beta.Messages.BetaToolUnion[] = [
        { type: 'web_search_20260318', name: 'web_search', max_uses: o.searches, allowed_callers: ['direct'] },
        { name: 'check_pages', description: o.about ?? COUNTS, strict: true, input_schema: { type: 'object', properties: { urls: { type: 'array', items: { type: 'string' } } }, required: ['urls'], additionalProperties: false } },
        { name: 'propose', description: o.propose.description, strict: true, input_schema: o.propose.schema as Anthropic.Beta.Messages.BetaTool.InputSchema },
      ]
      const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: o.prompt }]
      let nudged = 0
      try {
        for (let i = 0; i < 24; i++) {
          const m = await turn({ system: o.system, messages, tools, output_config: { effort: 'medium' } }, o.signal, i ? 0.1 : 0.6, 0.35, s => s.on('contentBlock', b => { if (b.type === 'server_tool_use' && b.name === 'web_search') o.onSearch(String((b.input as { query?: string }).query ?? '')) }))
          messages.push({ role: 'assistant', content: m.content })
          if (m.stop_reason === 'pause_turn') continue
          const calls = m.content.filter(b => b.type === 'tool_use')
          if (m.stop_reason !== 'tool_use' || !calls.length) {
            if (nudged++) break
            messages.push({ role: 'user', content: 'Call propose now with the best result you have.' })
            continue
          }
          const end = calls.find(b => b.name === 'propose')
          if (end) return end.input
          messages.push({ role: 'user', content: await Promise.all(calls.map(async b => ({ type: 'tool_result' as const, tool_use_id: b.id, content: await o.check(((b.input as { urls?: unknown }).urls as string[] ?? []).filter(u => typeof u === 'string').slice(0, 8)) }))) })
        }
      } catch (e) { throw explain(e) }
      throw new Error('Claude did not finish the search. Try again.')
    },
    async write(o) {
      try {
        const m = await turn({ system: o.system, messages: [{ role: 'user', content: [...(o.parts ?? []).flatMap(block), { type: 'text', text: o.prompt }] }], output_config: { effort: o.small ? 'low' : 'medium', format: { type: 'json_schema', schema: o.schema } } }, o.signal, o.least ?? (o.small ? 0.1 : 0.6), 0, s => s.on('text', (_, all) => o.onLength(all.length)))
        return JSON.parse(m.content.map(b => b.type === 'text' ? b.text : '').join(''))
      } catch (e) { if (e instanceof SyntaxError) throw new Error('Claude sent an answer that could not be read. Try again.'); throw explain(e) }
    },
  }
}
