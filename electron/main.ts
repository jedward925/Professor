import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, Notification, protocol, shell } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { claude, testKey } from '../core/claude.ts'
import { Core, type Event } from '../core/core.ts'
import { safeUrl, useFetch } from '../core/net.ts'
import { keeper } from './keys.ts'
import { createPage, type PageEvent } from './page.ts'

const TEST = !app.isPackaged && process.env.PROFESSOR_TEST === '1'
const ORIGIN = 'professor://app'
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.ttf': 'font/ttf', '.woff': 'font/woff', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
if (TEST) app.setPath('userData', process.env.PROFESSOR_DIR!)
protocol.registerSchemesAsPrivileged([{ scheme: 'professor', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const visit = (raw: string) => { const url = safeUrl(raw); if (!url) return; if (TEST) console.log('would open', url); else shell.openExternal(url) }
let core: Core, win: BrowserWindow | null = null
const send = (e: Event | PageEvent) => { if (win && !win.isDestroyed()) win.webContents.send('event', e) }

function serve(request: Request): Response {
  const url = new URL(request.url), root = join(__dirname, 'renderer')
  const saved = url.pathname.match(/^\/files\/([\da-f]{32}\.pdf)$/)?.[1]
  const file = saved ? join(core.files, saved) : join(root, normalize(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
  if (url.host !== 'app' || (!saved && !file.startsWith(root + sep)) || !existsSync(file)) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(readFileSync(file)), { headers: { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' } })
}

const page = createPage(() => win, visit, send, (url, spot) => { try { core.desk.setPlace(url, spot) } catch (e) { console.error('place', e) } }, TEST ? process.env.PROFESSOR_WEB : undefined)
const notes = new Set<Notification>()
function remind(n: { title: string; body: string }): Promise<void> {
  if (TEST) { console.log('would remind', n.title, '|', n.body); return Promise.resolve() }
  const note = new Notification({ title: n.title, body: n.body })
  notes.add(note)
  const front = (to: string) => { notes.delete(note); if (!win) { openWindow(); return } win.show(); win.focus(); win.webContents.send('menu', to) }
  note.on('click', () => front('today'))
  note.on('close', () => notes.delete(note))
  return new Promise((ok, no) => {
    note.on('show', () => ok())
    note.on('failed', (_, why) => { notes.delete(note); no(new Error(`Your Mac did not show the reminder. Allow Professor under Notifications in System Settings, then try again. (${why})`)) })
    setTimeout(ok, 4000)
    note.show()
  })
}

function openWindow() {
  const w = win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 820, minHeight: 600, show: false, title: 'Professor', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#151213' : '#ffffff',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !TEST },
  })
  w.webContents.setWindowOpenHandler(({ url }) => { visit(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) { e.preventDefault(); visit(url) } })
  w.webContents.session.setPermissionRequestHandler((_, __, ok) => ok(false))
  w.webContents.on('context-menu', (_, p) => { if (p.isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }]).popup({ window: w }); else if (p.selectionText) Menu.buildFromTemplate([{ role: 'copy' }]).popup({ window: w }) })
  w.once('ready-to-show', () => { if (!TEST) w.show() })
  w.on('close', () => { page.pageLeave() })
  w.on('closed', () => { win = null })
  w.webContents.on('render-process-gone', () => { page.pageLeave() })
  w.webContents.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) page.pageLeave() })
  w.loadURL(ORIGIN + '/')
}

function handle(channel: string, table: () => Record<string, (...a: any[]) => unknown>) {
  ipcMain.handle(channel, async (e, method: string, args: unknown[]) => {
    try {
      if (!e.senderFrame?.url.startsWith(ORIGIN + '/') || !Object.hasOwn(table(), method)) throw new Error('That action is not available.')
      return { value: await table()[method](...args) }
    } catch (err) { console.error(method, err); return { error: err instanceof Error ? err.message : String(err) } }
  })
}

function menu() {
  const go = (cmd: string) => () => { win?.webContents.send('menu', cmd) }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Professor', submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Settings…', accelerator: 'Cmd+,', click: go('settings') }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'File', submenu: [{ label: 'Find a course', accelerator: 'Cmd+N', click: go('find') }, { label: 'Review cards', accelerator: 'Cmd+R', click: go('review') }, { type: 'separator' }, { role: 'close' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])] },
    { role: 'windowMenu' },
  ]))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus() } else openWindow() })
  app.whenReady().then(() => {
    const keys = keeper(join(app.getPath('userData'), 'claude.key'), TEST), base = TEST ? process.env.PROFESSOR_API : undefined
    useFetch(TEST && process.env.PROFESSOR_WEB
      ? async (u, i) => { const r = await fetch(process.env.PROFESSOR_WEB + encodeURIComponent(u), { signal: i.signal }); Object.defineProperty(r, 'url', { value: u }); return r }
      : (u, i) => net.fetch(u, i as Parameters<typeof net.fetch>[1]))
    try {
      core = new Core(join(app.getPath('userData'), 'Courses'), spent => { const k = keys.read(); if (!k) throw new Error('Connect Claude in Settings first.'); return claude(k, spent, base) }, send)
    } catch (e) {
      dialog.showErrorBox('Professor could not open your courses', `${e instanceof Error ? e.message : e}\n\nNothing was changed.`)
      return app.quit()
    }
    protocol.handle('professor', serve)
    nativeTheme.themeSource = core.settings().theme
    handle('api', () => core.api)
    handle('native', () => ({
      connected: () => keys.has(),
      connect: async (raw: string) => { const k = String(raw).trim(); if (!k) throw new Error('Paste your API key first.'); await testKey(k, base); keys.save(k) },
      disconnect: () => keys.drop(),
      keyPage: () => visit('https://platform.claude.com/settings/keys'),
      theme: (t: 'system' | 'light' | 'dark') => { nativeTheme.themeSource = t },
      ...page,
      visit: (url: string) => visit(url),
      atLogin: () => app.isPackaged && app.getLoginItemSettings().openAtLogin,
      setAtLogin: (on: boolean) => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on }) },
      tryReminder: () => { if (!TEST && !Notification.isSupported()) throw new Error('This Mac does not allow notifications from Professor.'); return remind(core.nudge() ?? { title: 'Reminders are working', body: 'Nothing is due right now.' }) },
      folder: () => { if (!TEST) shell.openPath(core.dir) },
    }))
    menu()
    if (!(app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin)) openWindow()
    const check = () => { try { const n = core.reminder(); if (n) remind(n).catch(e => console.error('reminder', e)) } catch (e) { console.error('reminder', e) } }
    setTimeout(check, 8000)
    setInterval(check, 30000)
    const backup = () => { try { core.backup() } catch (e) { console.error('backup', e) } }
    setTimeout(backup, 5000)
    setInterval(backup, 3600000)
  })
  app.on('activate', () => { if (!win && core) openWindow() })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || TEST) app.quit() })
  app.on('will-quit', () => { try { core?.close() } catch (e) { console.error(e) } })
}
