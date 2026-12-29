import { createHash } from 'node:crypto'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { anchors, get, pull, safeUrl } from './net.ts'
import type { Opened } from './types.ts'

export const videoId = (raw: string): string => {
  try {
    const u = new URL(raw), h = u.hostname.replace(/^(www|m)\./, '')
    const id = h === 'youtu.be' ? u.pathname.slice(1) : /^youtube(-nocookie)?\.com$/.test(h) ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:embed|live|shorts)\/([\w-]+)/)?.[1] ?? '' : ''
    return /^[\w-]{11}$/.test(id) ? id : ''
  } catch { return '' }
}
const isPdf = (b: Uint8Array) => Buffer.from(b.subarray(0, 1024)).includes('%PDF-')
const busy = new Map<string, Promise<string>>()

export function savePdf(dir: string, url: string): Promise<string> {
  const name = createHash('sha256').update(url).digest('hex').slice(0, 32) + '.pdf', to = join(dir, name)
  if (existsSync(to)) return Promise.resolve(name)
  const on = busy.get(name)
  if (on) return on
  const job = (async () => { const b = await pull(url); if (!b || !isPdf(b)) return ''; writeFileSync(to + '.part', b, { mode: 0o600 }); renameSync(to + '.part', to); return name })().finally(() => busy.delete(name))
  busy.set(name, job)
  return job
}

export async function open(dir: string, raw: string): Promise<Opened> {
  const url = safeUrl(raw)
  if (!url) throw new Error('This link cannot be opened.')
  const id = videoId(url), u = new URL(url)
  if (id) return { kind: 'video', url, id }
  const pdf = async (at: string): Promise<Opened | null> => { const file = await savePdf(dir, at); return file ? { kind: 'pdf', url: at, file } : null }
  if (/\.pdf$/i.test(u.pathname)) return await pdf(url) ?? { kind: 'page', url }
  if (u.hostname === 'ocw.mit.edu' && /\/resources\/[^/]+\/?$/.test(u.pathname)) {
    const p = await get(url), all = p.state === 'open' ? anchors(p.html, p.url) : []
    const film = all.map(a => videoId(a.url)).find(Boolean), file = all.find(a => /^\/courses\/.*\.pdf$/i.test(new URL(a.url).pathname))
    if (film) return { kind: 'video', url, id: film }
    if (file) return await pdf(file.url) ?? { kind: 'page', url }
  }
  if (u.hostname === 'oyc.yale.edu' && /\/lecture-[\w-]+\/?$/.test(u.pathname)) {
    const p = await get(url), film = p.state === 'open' ? anchors(p.html, p.url).map(a => videoId(a.url)).find(Boolean) : undefined
    if (film) return { kind: 'video', url, id: film }
  }
  return { kind: 'page', url }
}
