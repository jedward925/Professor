import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, Event as CoreEvent } from '../core/core.ts'
import type { createPage, PageEvent } from '../electron/page.ts'

export type Event = CoreEvent | PageEvent

type Reply = { value?: any; error?: string }
declare global { interface Window { bridge: { call(m: string, a: unknown[]): Promise<Reply>; native(m: string, a: unknown[]): Promise<Reply>; on(fn: (e: Event) => void): void; onMenu(fn: (cmd: string) => void): void } } }
const unwrap = (r: Reply) => { if (r.error) throw new Error(r.error); return r.value }
export const api = new Proxy({} as Api, { get: (_, m: string) => async (...a: unknown[]) => unwrap(await window.bridge.call(m, a)) })
const n = (m: string) => (...a: unknown[]) => window.bridge.native(m, a).then(unwrap)
export interface Ai { use: 'claude' | 'local'; key: boolean; search: boolean; model: 'ready' | 'missing' | 'off'; far: number; installed: boolean; ready: boolean }
export const native = { ai: n('ai') as () => Promise<Ai>, openOllama: n('openOllama'), getModel: n('getModel'), stopModel: n('stopModel'), searchKey: n('searchKey') as (key: string) => Promise<void>, searchPage: n('searchPage'), connected: n('connected') as () => Promise<boolean>, connect: n('connect') as (key: string) => Promise<void>, disconnect: n('disconnect'), keyPage: n('keyPage'), theme: n('theme'), folder: n('folder'), visit: n('visit') as (url: string) => Promise<void>, atLogin: n('atLogin') as () => Promise<boolean>, setAtLogin: n('setAtLogin') as (on: boolean) => Promise<void>, tryReminder: n('tryReminder'), openWork: n('openWork') as (file: string) => Promise<void>, pickFolder: n('pickFolder') as () => Promise<string>, showCopies: n('showCopies'), capture: n('capture') as (on: boolean) => Promise<boolean>, endCapture: n('endCapture') }
type PageApi = ReturnType<typeof createPage>
export const pane = { load: n('pageLoad') as PageApi['pageLoad'], place: n('pagePlace') as (b: { x: number; y: number; width: number; height: number } | null) => Promise<void>, go: n('pageGo') as (to: 'back' | 'forward' | 'reload') => Promise<void>, text: n('pageText') as PageApi['pageText'], time: n('pageTime') as PageApi['pageTime'], seek: n('pageSeek') as PageApi['pageSeek'], leave: n('pageLeave') as PageApi['pageLeave'] }
export const pending = new Set<() => unknown>()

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

export function useSaver(start: string, save: (html: string) => Promise<unknown>, deps: unknown[]) {
  const next = useRef(start), saved = useRef(start), timer = useRef(0)
  const flush = useCallback(async () => { clearTimeout(timer.current); const v = next.current; if (v === saved.current) return true; const was = saved.current; saved.current = v; const ok = await attempt(async () => { await save(v); return true }); if (!ok) saved.current = was; return !!ok }, deps)
  useEffect(() => { pending.add(flush); const f = () => { flush() }; addEventListener('beforeunload', f); addEventListener('blur', f); return () => { pending.delete(flush); removeEventListener('beforeunload', f); removeEventListener('blur', f); flush() } }, [flush])
  return { flush, set: (v: string) => { next.current = v; clearTimeout(timer.current); timer.current = window.setTimeout(flush, 500) } }
}
export const go = (path: string) => { location.hash = '#/' + path }
export function useRoute() {
  const read = () => location.hash.replace(/^#\//, '') || 'today'
  const [r, set] = useState(read)
  useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return r.split('/')
}
