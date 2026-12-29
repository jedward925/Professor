import { Menu, net, session, WebContentsView, type BrowserWindow } from 'electron'
import { safeUrl } from '../core/net.ts'

const REFERRER = 'https://github.com/jedward925/Professor'
export interface Web { url: string; host: string; loading: boolean; back: boolean; forward: boolean; failed: boolean }
export type PageEvent = { kind: 'web'; web: Web } | { kind: 'pdf'; url: string } | { kind: 'quote'; text: string; to: 'card' | 'note' }
type Load = { kind: 'video'; id: string; url: string; spot: number } | { kind: 'page'; url: string }
type Box = { x: number; y: number; width: number; height: number }

export function createPage(win: () => BrowserWindow | null, visit: (url: string) => void, tell: (e: PageEvent) => void, keep: (url: string, spot: number) => void, stand?: string) {
  const prefs = { partition: 'persist:study', sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, autoplayPolicy: 'no-user-gesture-required' as const }
  let view: WebContentsView | null = null, now: Load | null = null, failed = false, full = false, ready = false, bare = false, box: Box | null = null, shown = false, timer: NodeJS.Timeout | undefined
  const film = (id: string, spot: number) => `https://www.youtube-nocookie.com/embed/${id}?rel=0&start=${Math.floor(spot)}&autoplay=1`
  const state = (): Web => { const c = view?.webContents, url = c?.getURL() ?? ''; let host = ''; try { host = new URL(url).hostname.replace(/^www\./, '') } catch {} return { url, host, loading: !!c?.isLoadingMainFrame(), back: !!c?.navigationHistory.canGoBack(), forward: !!c?.navigationHistory.canGoForward(), failed } }
  const say = () => tell({ kind: 'web', web: state() })
  const run = async <T,>(js: string, or: T): Promise<T> => { const c = view?.webContents; if (!c || c.isDestroyed() || !/^https:/.test(c.getURL())) return or; try { return await Promise.race([c.executeJavaScript(js, true) as Promise<T>, new Promise<T>(r => setTimeout(r, 1500, or))]) } catch { return or } }
  const time = () => run('(() => { const v = document.querySelector("video"); return v ? [v.currentTime || 0, v.duration || 0] : null })()', null as [number, number] | null)
  const save = async () => { const l = now; if (l?.kind !== 'video') return; const t = await time(); if (t && now === l && t[0] > 5) keep(l.url, t[1] && t[0] > t[1] * 0.97 ? 0 : t[0]) }
  const refused = async () => { const l = now; if (l?.kind !== 'video' || bare) return; if (await run('!!document.querySelector(".ytp-error")', false) && now === l) { bare = true; view?.webContents.loadURL(`https://www.youtube.com/watch?v=${l.id}`).catch(() => {}) } }
  const place = () => {
    const w = win()
    if (!view || !w) return
    if (full) { const [width, height] = w.getContentSize(); view.setBounds({ x: 0, y: 0, width, height }); return view.setVisible(true) }
    const z = w.webContents.getZoomFactor(), on = shown && !!box && !failed
    if (box) view.setBounds({ x: Math.round(box.x * z), y: Math.round(box.y * z), width: Math.round(box.width * z), height: Math.round(box.height * z) })
    if (!on && view.webContents.isFocused()) w.webContents.focus()
    view.setVisible(on)
  }
  const lock = () => {
    if (ready) return
    ready = true
    const s = session.fromPartition(prefs.partition), ok = (p: string) => p === 'fullscreen' || p === 'clipboard-sanitized-write'
    s.setPermissionRequestHandler((_, p, done) => done(ok(p)))
    s.setPermissionCheckHandler((_, p) => ok(p))
    s.on('will-download', (e, item) => { e.preventDefault(); const url = safeUrl(item.getURL()); if (url && (item.getMimeType() === 'application/pdf' || /\.pdf$/i.test(new URL(url).pathname))) tell({ kind: 'pdf', url }); else if (url) visit(url) })
    if (stand) s.protocol.handle('https', r => net.fetch(stand + encodeURIComponent(r.url)))
  }
  const make = () => {
    const w = win()
    if (view || !w) return
    lock()
    view = new WebContentsView({ webPreferences: prefs })
    view.setBackgroundColor('#ffffff')
    view.setVisible(false)
    const c = view.webContents
    const stay = (e: { preventDefault(): void }, raw: string) => {
      const url = safeUrl(raw)
      if (!url) return e.preventDefault()
      if (/\.pdf$/i.test(new URL(url).pathname)) { e.preventDefault(); tell({ kind: 'pdf', url }) }
    }
    c.on('will-navigate', stay)
    c.on('will-redirect', (e, url, _, main) => { if (main) stay(e, url) })
    c.setWindowOpenHandler(({ url: raw }) => {
      const url = safeUrl(raw)
      if (url && now?.kind === 'page') { if (/\.pdf$/i.test(new URL(url).pathname)) tell({ kind: 'pdf', url }); else c.loadURL(url).catch(() => {}) } else if (url) visit(url)
      return { action: 'deny' }
    })
    c.on('did-start-loading', say)
    c.on('did-stop-loading', () => { say(); setTimeout(refused, 2500) })
    c.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument && failed) { failed = false; place() } })
    c.on('did-navigate', say)
    c.on('did-navigate-in-page', say)
    c.on('did-fail-load', (_, code, __, ___, main) => { if (main && code !== -3) { failed = true; place(); say() } })
    c.on('render-process-gone', () => { failed = true; place(); say() })
    c.on('enter-html-full-screen', () => { full = true; setTimeout(place, 50) })
    c.on('leave-html-full-screen', () => { full = false; place() })
    c.on('context-menu', (_, p) => {
      const text = p.selectionText.trim(), link = safeUrl(p.linkURL), items: Electron.MenuItemConstructorOptions[] = p.isEditable ? [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }] : text ? [{ role: 'copy' }, { type: 'separator' }, { label: 'Make a card from this', click: () => tell({ kind: 'quote', text, to: 'card' }) }, { label: 'Add this to my notes', click: () => tell({ kind: 'quote', text, to: 'note' }) }] : link ? [{ label: 'Open link in browser', click: () => visit(link) }] : []
      const w = win()
      if (items.length && w) Menu.buildFromTemplate(items).popup({ window: w })
    })
    w.contentView.addChildView(view)
    w.on('resize', () => { if (full) place() })
  }
  let line: Promise<unknown> = Promise.resolve()
  const queue = <A extends unknown[]>(f: (...a: A) => Promise<void>) => (...a: A): Promise<void> => { const p = line.then(() => f(...a)); line = p.catch(() => {}); return p }
  const leave = async () => { clearInterval(timer); await save(); const v = view, w = win(); view = null; now = null; full = false; if (v && !v.webContents.isDestroyed()) { if (w && !w.isDestroyed()) w.contentView.removeChildView(v); v.webContents.close() } }
  const api = {
    pageLoad: queue(async (l: Load) => {
      const url = safeUrl(l.url)
      if (!url || (l.kind === 'video' && !/^[\w-]{11}$/.test(l.id))) throw new Error('This link cannot be opened.')
      await leave()
      make()
      now = { ...l, url }; failed = false; bare = false
      place()
      if (l.kind === 'video') { view?.webContents.loadURL(film(l.id, Math.max(0, +l.spot || 0)), { httpReferrer: REFERRER }).catch(() => {}); timer = setInterval(save, 5000) } else view?.webContents.loadURL(url).catch(() => {})
    }),
    pagePlace: (b: Box | null) => { if (b) box = b; shown = !!b; place() },
    pageGo: (to: 'back' | 'forward' | 'reload') => { const c = view?.webContents; if (!c) return; if (to === 'back') c.navigationHistory.goBack(); else if (to === 'forward') c.navigationHistory.goForward(); else c.reload() },
    pageText: () => run('String(getSelection() || "").trim().slice(0, 4000)', ''),
    pageTime: async () => Math.floor((await time())?.[0] ?? 0),
    pageSeek: async (t: number) => {
      const l = now, at = Math.max(0, Math.floor(+t || 0))
      if (l?.kind !== 'video') return
      if (!await run(`(() => { const v = document.querySelector("video"); if (!v || !v.duration) return false; v.currentTime = ${at}; v.play(); return true })()`, false)) view?.webContents.loadURL(film(l.id, at), { httpReferrer: REFERRER }).catch(() => {})
    },
    pageLeave: queue(leave),
  }
  return api
}
