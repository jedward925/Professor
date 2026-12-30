import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, screen, nativeTheme, net, Notification, protocol, shell } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { claude, testKey } from '../core/claude.ts'
import { type Fetch, fetchModel, freeSearch, HOST, local, localState, webSearch } from '../core/local.ts'
import { Core, type Event } from '../core/core.ts'
import { safeUrl, useFetch } from '../core/net.ts'
import type { Tools } from '../core/work.ts'
import { keeper } from './keys.ts'
import { createPage, type PageEvent } from './page.ts'

const TEST = !app.isPackaged && process.env.PROFESSOR_TEST === '1'
const ORIGIN = 'professor://app'
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.ttf': 'font/ttf', '.woff': 'font/woff', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
if (TEST) app.setPath('userData', process.env.PROFESSOR_DIR!)
protocol.registerSchemesAsPrivileged([{ scheme: 'professor', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const visit = (raw: string) => { const url = safeUrl(raw); if (!url) return; if (TEST) console.log('would open', url); else shell.openExternal(url) }
const run = promisify(execFile)
const tools: Tools = {
  pdf: async path => {
    const at = pathToFileURL(join(__dirname, 'pdf.mjs')).href, lib: typeof import('pdfjs-dist') = await import(at)
    const task = lib.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0, cMapUrl: join(__dirname, 'renderer/pdf/cmaps') + sep, cMapPacked: true, standardFontDataUrl: join(__dirname, 'renderer/pdf/standard_fonts') + sep }), doc = await task.promise
    try {
      let text = ''
      for (let p = 1; p <= doc.numPages && text.length < 400_000; p++) text += `[page ${p}]\n` + (await (await doc.getPage(p)).getTextContent()).items.map(i => 'str' in i ? i.str + (i.hasEOL ? '\n' : '') : '').join('') + '\n\n'
      return { text, pages: doc.numPages }
    } finally { task.destroy() }
  },
  photo: async (bytes, ext) => {
    if (!/^\.(heic|heif|tiff?|jpe?g|png|webp|gif)$/.test(ext)) throw new Error('That is not a photo.')
    const dir = mkdtempSync(join(tmpdir(), 'professor-'))
    try { writeFileSync(join(dir, 'in' + ext), bytes); await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', join(dir, 'in' + ext), '--out', join(dir, 'out.jpg')], { timeout: 30000 }); return new Uint8Array(readFileSync(join(dir, 'out.jpg'))) } catch { throw new Error('That photo could not be read. Save it as a JPEG or a PDF and try again.') } finally { rmSync(dir, { recursive: true, force: true }) }
  },
  words: async path => (await run('/usr/bin/textutil', ['-convert', 'txt', '-stdout', '-encoding', 'UTF-8', path], { timeout: 30000, maxBuffer: 20_000_000 })).stdout,
}
let core: Core, win: BrowserWindow | null = null
const send = (e: Event | PageEvent) => { if (win && !win.isDestroyed()) win.webContents.send('event', e) }

function serve(request: Request): Response {
  const url = new URL(request.url), root = join(__dirname, 'renderer')
  const saved = url.pathname.match(/^\/(files|work|pics)\/([\da-f]{32}\.(?:pdf|jpg))$/)
  const file = saved ? join(saved[1] === 'files' ? core.files : saved[1] === 'pics' ? core.pics : core.works.dir, saved[2]) : join(root, normalize(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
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

let slip: BrowserWindow | null = null
function capture() {
  if (slip) { if (slip.isVisible()) return slip.hide(); return present() }
  slip = new BrowserWindow({ width: 520, height: 176, show: false, frame: false, resizable: false, fullscreenable: false, minimizable: false, maximizable: false, alwaysOnTop: true, skipTaskbar: true, type: 'panel', title: 'Quick thought', backgroundColor: nativeTheme.shouldUseDarkColors ? '#201b1c' : '#ffffff', webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } })
  slip.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  slip.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  slip.webContents.on('will-navigate', e => e.preventDefault())
  slip.on('blur', () => { if (!TEST) slip?.hide() })
  slip.on('closed', () => { slip = null })
  slip.once('ready-to-show', present)
  slip.loadURL(ORIGIN + '/#/capture')
}
function present() {
  if (!slip || TEST) return
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  slip.setPosition(Math.round(a.x + (a.width - 520) / 2), Math.round(a.y + a.height * 0.22)); slip.show(); slip.focus()
}
const SHORTCUT = 'Control+Alt+N'
const listen = (on: boolean): boolean => { globalShortcut.unregister(SHORTCUT); return !on || TEST || globalShortcut.register(SHORTCUT, capture) }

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
    { label: 'File', submenu: [{ label: 'Find a course', accelerator: 'Cmd+N', click: go('find') }, { label: 'Review cards', accelerator: 'Cmd+R', click: go('review') }, { label: 'New quick thought', accelerator: 'Cmd+Shift+N', click: capture }, { type: 'separator' }, { label: 'Search everything', accelerator: 'Cmd+K', click: go('seek') }, { type: 'separator' }, { role: 'close' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ label: 'Show or hide the side panel', accelerator: 'Cmd+\\', click: go('panel') }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])] },
    { role: 'windowMenu' },
  ]))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus() } else openWindow() })
  app.whenReady().then(() => {
    const keys = keeper(join(app.getPath('userData'), 'claude.key'), TEST), base = TEST ? process.env.PROFESSOR_API : undefined
    const searchKey = keeper(join(app.getPath('userData'), 'search.key'), TEST), host = TEST ? process.env.PROFESSOR_API! : HOST, call: Fetch = (u, i) => net.fetch(u, i as Parameters<typeof net.fetch>[1])
    let pull: AbortController | null = null, far = 0
    const ai = async () => { const use = core.settings().ai, model = use === 'local' ? await localState(call, host) : 'off', key = keys.has(); return { use, key, search: searchKey.has(), model, far: pull ? far : -1, installed: TEST || existsSync('/Applications/Ollama.app'), ready: use === 'local' ? model === 'ready' : key } }
    useFetch(TEST && process.env.PROFESSOR_WEB
      ? async (u, i) => { const r = await fetch(process.env.PROFESSOR_WEB + encodeURIComponent(u), { signal: i.signal }); Object.defineProperty(r, 'url', { value: u }); return r }
      : (u, i) => net.fetch(u, i as Parameters<typeof net.fetch>[1]))
    try {
      core = new Core(join(app.getPath('userData'), 'Courses'), meter => { if (core.settings().ai === 'local') { const k = searchKey.read(); return local(call, k ? webSearch(call, k) : freeSearch, host) } const k = keys.read(); if (!k) throw new Error('Connect Claude in Settings first.'); return claude(k, meter, base) }, send, tools)
    } catch (e) {
      dialog.showErrorBox('Professor could not open your courses', `${e instanceof Error ? e.message : e}\n\nNothing was changed.`)
      return app.quit()
    }
    protocol.handle('professor', serve)
    nativeTheme.themeSource = core.settings().theme
    handle('api', () => core.api)
    handle('native', () => ({
      ai, connected: async () => (await ai()).ready,
      openOllama: async () => { if (TEST) return; if (existsSync('/Applications/Ollama.app')) await run('/usr/bin/open', ['-g', '-a', '/Applications/Ollama.app']); else visit('https://ollama.com/download') },
      getModel: () => { if (pull) return; const c = pull = new AbortController(); far = 0; const say = (percent: number) => { far = percent; send({ kind: 'model', percent }) }; return fetchModel(call, n => { if (n !== far) say(n) }, c.signal, host).catch(e => { if (!c.signal.aborted) throw e }).finally(() => { pull = null; say(-1) }) },
      stopModel: () => pull?.abort(),
      searchKey: (raw: string) => { const k = String(raw).trim(); if (k) searchKey.save(k); else searchKey.drop() },
      searchPage: () => visit('https://ollama.com/settings/keys'),
      connect: async (raw: string) => { const k = String(raw).trim(); if (!k) throw new Error('Paste your API key first.'); await testKey(k, base); keys.save(k) },
      disconnect: () => keys.drop(),
      keyPage: () => visit('https://platform.claude.com/settings/keys'),
      theme: (t: 'system' | 'light' | 'dark') => { nativeTheme.themeSource = t },
      ...page,
      visit: (url: string) => visit(url),
      atLogin: () => app.isPackaged && app.getLoginItemSettings().openAtLogin,
      setAtLogin: (on: boolean) => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on }) },
      tryReminder: () => { if (!TEST && !Notification.isSupported()) throw new Error('This Mac does not allow notifications from Professor.'); return remind(core.nudge() ?? { title: 'Reminders are working', body: 'Nothing is due right now.' }) },
      openWork: (file: string) => { if (/^[\da-f]{32}\.\w{1,5}$/.test(file) && existsSync(join(core.works.dir, file)) && !TEST) shell.showItemInFolder(join(core.works.dir, file)) },
      pickFolder: async () => { if (TEST) return process.env.PROFESSOR_DIR!; const r = await dialog.showOpenDialog(win!, { title: 'Choose a folder for copies of your notes', buttonLabel: 'Keep copies here', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? '' : r.filePaths[0] },
      showCopies: () => { const to = core.settings().copies; if (to && !TEST) shell.openPath(existsSync(join(to, 'Professor notes')) ? join(to, 'Professor notes') : to) },
      capture: (on: boolean) => listen(!!on),
      endCapture: () => { slip?.hide() },
      folder: () => { if (!TEST) shell.openPath(core.dir) },
    }))
    menu()
    if (core.settings().capture && !listen(true)) console.error('capture', 'shortcut taken')
    setTimeout(() => { core.settleIn().catch(e => console.error('subjects', e)) }, 12000)
    if (!(app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin)) openWindow()
    const check = () => { try { const n = core.timeUp() ?? core.reminder(); if (n) remind(n).catch(e => console.error('reminder', e)) } catch (e) { console.error('reminder', e) } }
    setTimeout(check, 8000)
    setInterval(check, 30000)
    const copy = () => { try { core.copy() } catch (e) { console.error('copies', e) } }
    setTimeout(copy, 20000)
    setInterval(copy, 300000)
    const backup = () => { try { core.backup() } catch (e) { console.error('backup', e) } }
    setTimeout(backup, 5000)
    setInterval(backup, 3600000)
  })
  app.on('activate', () => { if (!win && core && !slip?.isVisible()) openWindow() })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || TEST) app.quit() })
  app.on('will-quit', () => { globalShortcut.unregisterAll(); try { core?.copy() } catch (e) { console.error('copies', e) } try { core?.close() } catch (e) { console.error(e) } })
}
