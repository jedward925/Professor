import type { State } from './types.ts'

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const LIMIT = 4_000_000

export interface Page { url: string; state: State; html: string; type: string }

export function safeUrl(raw: string, base?: string): string {
  try {
    const u = new URL(raw.replace(/&amp;/g, '&').replace(/&#43;/g, '+'), base)
    if (u.protocol === 'http:' && !u.port) u.protocol = 'https:'
    const h = u.hostname
    if (u.protocol !== 'https:' || u.port || u.username || !h.includes('.') || h.startsWith('[') || /^[\d.]+$/.test(h) || /\.(local|internal|localhost|home|lan|arpa)$/i.test(h)) return ''
    u.hash = ''
    return u.href
  } catch { return '' }
}

let active = 0
const line: (() => void)[] = []
async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (active >= 12) await new Promise<void>(r => line.push(r)); else active++
  try { return await run() } finally { const next = line.shift(); if (next) next(); else active-- }
}

async function body(r: Response): Promise<string> {
  if (!r.body) return ''
  const reader = r.body.getReader(), parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value); size += value.length
    if (size > LIMIT) { await reader.cancel(); break }
  }
  return new TextDecoder().decode(Buffer.concat(parts))
}

export type Get = (url: string, signal?: AbortSignal) => Promise<Page>

let fetcher: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i)
export const useFetch = (f: typeof fetcher) => { fetcher = f }

export const get: Get = (raw, signal) => slot(async () => {
  const url = safeUrl(raw)
  if (!url) return { url: raw, state: 'dead', html: '', type: '' }
  try {
    const stop = AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])])
    const r = await fetcher(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' }, credentials: 'omit', signal: stop })
    const type = r.headers.get('content-type') ?? '', at = safeUrl(r.url || url)
    const quit = async (state: State): Promise<Page> => { await r.body?.cancel().catch(() => {}); return { url: at || url, state, html: '', type } }
    if (!at) return await quit('dead')
    if (r.status === 404 || r.status === 410 || r.status === 400) return await quit('dead')
    if (!r.ok) return await quit('blocked')
    if (!/html|json|xml|text/.test(type)) return await quit('open')
    return { url: at, state: 'open', html: await body(r), type }
  } catch (e) {
    if (signal?.aborted) throw e
    const why = String((e as { cause?: { code?: string } }).cause?.code ?? '') + String((e as Error).message)
    return { url, state: /ENOTFOUND|ECONNREFUSED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED/.test(why) ? 'dead' : 'blocked', html: '', type: '' }
  }
})

const HEAVY = 120_000_000
export const pull = (raw: string): Promise<Uint8Array | null> => slot(async () => {
  const url = safeUrl(raw)
  if (!url) return null
  try {
    const r = await fetcher(url, { headers: { 'user-agent': UA, accept: 'application/pdf,*/*;q=0.8' }, credentials: 'omit', signal: AbortSignal.timeout(90000) })
    if (!r.ok || !r.body || !safeUrl(r.url || url) || +(r.headers.get('content-length') ?? 0) > HEAVY) { await r.body?.cancel().catch(() => {}); return null }
    const reader = r.body.getReader(), parts: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value); size += value.length
      if (size > HEAVY) { await reader.cancel(); return null }
    }
    return Buffer.concat(parts)
  } catch { return null }
})

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é' }
export const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff))).replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
export const text = (html: string) => decode(html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/(p|li|tr|h\d|div|section|dd|dt)>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]+>/g, ' ')).replace(/[ \t\r\f\v\u00a0]+/g, ' ').replace(/ ?\n[\s|]*/g, '\n').trim()
export const flat = (html: string) => text(html).replace(/\s+/g, ' ').trim()
export const titleOf = (html: string) => flat(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
export function mainOf(html: string): string {
  const m = html.match(/<(main|article)\b[\s\S]*<\/\1>/i)?.[0]
  return m && m.length > 1500 ? m : html.replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, ' ')
}
export interface Anchor { url: string; label: string; near: string }
export function anchors(html: string, base: string): Anchor[] {
  const out: Anchor[] = []
  const near = (at: number) => text(html.slice(Math.max(0, at - 700), at).replace(/^[^<]*>/, '').replace(/<a\b[\s\S]*?<\/a>/gi, ' ').replace(/<[^>]*$/, '')).split(/\n| \| /).map(x => x.replace(/^[\s|·•()[\]-]+|[\s|·•()[\]-]+$/g, '')).filter(x => /[a-z]{3}/i.test(x) && !/:$|^duration/i.test(x)).pop()?.slice(-90) ?? ''
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
    const url = href && safeUrl(decode(href[1] ?? href[2] ?? href[3] ?? ''), base)
    if (url) out.push({ url, label: flat(m[2]) || decode(m[1].match(/\b(?:title|aria-label)\s*=\s*"([^"]*)"/i)?.[1] ?? ''), near: near(m.index) })
  }
  for (const m of html.matchAll(/<iframe\b[^>]*\bsrc\s*=\s*"([^"]+)"/gi)) { const id = m[1].match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/)?.[1]; if (id) out.push({ url: `https://www.youtube.com/watch?v=${id}`, label: '', near: near(m.index) }) }
  return out
}
