import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, Event } from '../core/core.ts'

type Reply = { value?: any; error?: string }
declare global { interface Window { bridge: { call(m: string, a: unknown[]): Promise<Reply>; native(m: string, a: unknown[]): Promise<Reply>; on(fn: (e: Event) => void): void; onMenu(fn: (cmd: string) => void): void } } }
const unwrap = (r: Reply) => { if (r.error) throw new Error(r.error); return r.value }
export const api = new Proxy({} as Api, { get: (_, m: string) => async (...a: unknown[]) => unwrap(await window.bridge.call(m, a)) })
const n = (m: string) => (...a: unknown[]) => window.bridge.native(m, a).then(unwrap)
export const native = { connected: n('connected') as () => Promise<boolean>, connect: n('connect') as (key: string) => Promise<void>, disconnect: n('disconnect'), keyPage: n('keyPage'), theme: n('theme'), folder: n('folder') }

const hears = new Set<(e: Event) => void>()
window.bridge.on(e => hears.forEach(f => f(e)))
export const useEvent = (f: (e: Event) => void) => { const r = useRef(f); r.current = f; useEffect(() => { const g = (e: Event) => r.current(e); hears.add(g); return () => { hears.delete(g) } }, []) }

export function useData<T>(load: () => Promise<T>, deps: unknown[]): [T | undefined, () => void, string] {
  const [data, setData] = useState<T>(), [error, setError] = useState(''), seq = useRef(0)
  const run = useCallback(() => { const k = ++seq.current; load().then(d => { if (k === seq.current) { setData(d); setError('') } }, e => { if (k === seq.current) setError(e.message) }) }, deps)
  useEffect(() => { run(); return () => { seq.current++ } }, [run])
  return [data, run, error]
}

let say: (m: string, act?: { label: string; run: () => void }, bad?: boolean) => void = () => {}
export const setToaster = (f: typeof say) => { say = f }
export const toast = (m: string, act?: { label: string; run: () => void }) => say(m, act)
export const attempt = async <T,>(p: () => Promise<T>): Promise<T | undefined> => { try { return await p() } catch (e) { say(e instanceof Error ? e.message : String(e), undefined, true); return undefined } }

export const go = (path: string) => { location.hash = '#/' + path }
export function useRoute() {
  const read = () => location.hash.replace(/^#\//, '') || 'today'
  const [r, set] = useState(read)
  useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return r.split('/')
}
