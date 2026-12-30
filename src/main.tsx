import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BookMarked, Compass, GraduationCap, Layers, LayoutDashboard, NotebookPen, Search, Settings as Gear } from 'lucide-react'
import type { Settings } from '../core/core.ts'
import { api, attempt, go, native, setToaster, toast, useData, useEvent, useRoute } from './api.ts'
import { CardsPage, ReviewPage } from './cards.tsx'
import { SheetPage } from './notebook.tsx'
import { CapturePage, NotesPage } from './notes.tsx'
import { ProgressPage } from './progress.tsx'
import { Seek } from './seek.tsx'
import { StudyPage } from './study.tsx'
import { FindPage, SearchPage } from './find.tsx'
import { CoursePage, CoursesPage } from './course.tsx'
import { BookPage, BooksPage } from './books.tsx'
import { Dashboard } from './home.tsx'
import { Page, Seg } from './ui.tsx'
import './style.css'

const NAV = [['today', 'Dashboard', LayoutDashboard], ['courses', 'Courses', GraduationCap], ['cards', 'Cards', Layers], ['books', 'Books', BookMarked], ['notes', 'Notebook', NotebookPen], ['progress', 'Progress', Compass], ['find', 'Find a course', Search]] as const

function App() {
  const [page, arg, part, where] = useRoute()
  const [note, setNote] = useState<{ m: string; act?: { label: string; run: () => void }; bad?: boolean } | null>(null), timer = useRef(0), [find, setFind] = useState(false)
  useEffect(() => {
    setToaster((m, act, bad) => { clearTimeout(timer.current); setNote({ m, act, bad }); timer.current = window.setTimeout(() => setNote(null), bad ? 9000 : 5000) })
    window.bridge.onMenu(c => { if (document.querySelector('dialog[open]')) return; if (c === 'seek') { if (document.activeElement?.closest('.ProseMirror') && !getSelection()?.isCollapsed) dispatchEvent(new Event('professor-link')); else setFind(true) } else if (c === 'panel') dispatchEvent(new Event('professor-panel')); else go(c) })
  }, [])
  useEvent(e => { if (e.kind === 'search' && !location.hash.endsWith('search/' + e.id)) attempt(async () => { const s = await api.search(e.id); if (s.state === 'done') toast(`Finished searching for ${s.subject}`, { label: 'Open', run: () => go('search/' + e.id) }) }) })
  const bubble = <div className="toasts" role="status" popover="manual" ref={el => { if (el && note) { try { el.hidePopover() } catch {} el.showPopover() } }}>{note && <div className={note.bad ? 'bad' : ''}>{note.m}{note.act && <button onClick={() => { const a = note.act!; setNote(null); a.run() }}>{note.act.label}</button>}</div>}</div>, seek = find && <Seek onClose={() => setFind(false)} />
  if (page === 'capture') return <CapturePage />
  if (page === 'study') return <><StudyPage key={arg} id={+arg} part={+part || 0} where={where ?? ''} />{bubble}{seek}</>
  if (page === 'notebook') return <><SheetPage key={arg + ':' + part} course={+arg} week={+part} />{bubble}{seek}</>
  const here = page === 'course' ? 'courses' : page === 'search' ? 'find' : page === 'review' ? 'cards' : page === 'book' ? 'books' : page
  return (
    <>
      <aside className="rail"><div className="brand">Professor</div>
        <nav aria-label="Main">{NAV.map(([id, n, I]) => <button key={id} aria-current={here === id ? 'page' : undefined} onClick={() => go(id)}><I size={22} strokeWidth={1.6} />{n}</button>)}</nav>
        <button className="bottom" aria-current={here === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Gear size={22} strokeWidth={1.6} />Settings</button></aside>
      <main key={page + (page === 'notes' || page === 'progress' ? '' : arg ?? '')}>{page === 'find' ? <FindPage start={decodeURIComponent(arg ?? '')} /> : page === 'search' ? <SearchPage id={+arg} /> : page === 'courses' ? <CoursesPage /> : page === 'course' ? <CoursePage id={+arg} /> : page === 'cards' ? <CardsPage open={+arg || 0} /> : page === 'review' ? <ReviewPage course={+arg || 0} /> : page === 'notes' ? <NotesPage tab={arg === 'rough' || arg === 'thoughts' ? arg : 'pages'} /> : page === 'progress' ? <ProgressPage tab={arg === 'weak' ? 'weak' : 'map'} /> : page === 'books' ? <BooksPage find={decodeURIComponent(arg ?? '')} /> : page === 'book' ? <BookPage id={+arg} /> : page === 'settings' ? <SettingsPage /> : <Dashboard />}</main>
      {bubble}{seek}
    </>
  )
}

const money = (d: number) => d > 0 && d < 0.01 ? 'under $0.01' : `$${d.toFixed(2)}`
function Brains({ s, set }: { s: Settings; set: (p: Partial<Settings>) => Promise<void> }) {
  const [ai, again] = useData(() => native.ai(), [s.ai]), [spent] = useData(() => api.spent(), []), [far, setFar] = useState(-1)
  const [key, setKey] = useState(''), [busy, setBusy] = useState(false), [web, setWeb] = useState('')
  useEvent(e => { if (e.kind === 'model') { setFar(e.percent); if (e.percent < 0) again() } })
  useEffect(() => { if (ai) setFar(ai.far) }, [ai])
  useEffect(() => { if (s.ai !== 'local') return; const t = setInterval(again, 4000); return () => clearInterval(t) }, [s.ai, again])
  const connect = async () => { setBusy(true); await attempt(async () => { await native.connect(key); setKey(''); again(); toast('Claude is connected') }); setBusy(false) }
  if (!ai) return null
  return (
    <section><h2>AI</h2>
      <Seg label="AI" value={s.ai} onChange={ai => set({ ai })} options={[['claude', 'Claude'], ['local', 'Free model on this Mac']]} />
      {s.ai === 'claude' ? <>
        {ai.key ? <div className="row"><p>Connected.</p><button onClick={() => attempt(async () => { await native.disconnect(); again() })}>Disconnect</button></div> : <>
          <p>Claude Opus 5.6 finds courses, builds your syllabus and suggests grades. You need an API key from the Claude Platform, which bills your account for what you use. This is separate from a Claude subscription.</p>
          <form className="row" onSubmit={e => { e.preventDefault(); if (key.trim() && !busy) connect() }}><input type="password" className="grow" aria-label="API key" placeholder="Paste your API key" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} /><button className="primary" disabled={!key.trim() || busy}>{busy ? 'Checking' : 'Connect'}</button></form>
          <p><button className="link" onClick={() => native.keyPage()}>Get an API key</button></p></>}
        <label className="row">Monthly limit $<input key={s.limit} type="number" min={0} max={1000} step={1} defaultValue={s.limit} aria-label="Monthly limit in dollars" onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} onBlur={e => { const v = +e.target.value; if (e.target.value === '' || !(v >= 0)) e.target.value = String(s.limit); else if (v !== s.limit) set({ limit: Math.min(1000, Math.round(v * 100) / 100) }) }} /></label>
        <p className="quiet">Professor stops before it would go over.{spent && ` Estimated cost so far: ${money(spent.month)} this month, ${money(spent.total)} in total.`}</p></> : <>
        <p>Inkling 2 Mini runs on this Mac through a free app called Ollama. It costs nothing and needs no key. It is slower than Claude and finds fewer courses.</p>
        {ai.model === 'ready' ? <p>Ready.</p> : ai.model === 'off' ? <div className="row"><p>{ai.installed ? 'Ollama is not running.' : 'Ollama is not on this Mac yet.'}</p><button className="primary" onClick={() => attempt(async () => { await native.openOllama(); again() })}>{ai.installed ? 'Open Ollama' : 'Get Ollama'}</button></div>
          : far >= 0 ? <div className="row"><progress value={far} max={100} aria-label="Download" /><span>{far}%</span><button onClick={() => native.stopModel()}>Stop</button></div> : <div className="row"><p>The model has to be downloaded once. It takes 19 GB of space and works best with 32 GB of memory.</p><button className="primary" onClick={() => { setFar(0); attempt(() => native.getModel()) }}>Download</button></div>}
        {ai.search ? <div className="row"><p>Searching the whole web with your Ollama account.</p><button onClick={() => attempt(async () => { await native.searchKey(''); again() })}>Remove the key</button></div> : <>
          <p>It searches MIT, Yale, OpenStax, the Open Textbook Library, Wikiversity and Wikibooks, which cover most school subjects and few hobbies or trades. To let it search the whole web, add a key from an Ollama account. This is optional.</p>
          <form className="row" onSubmit={e => { e.preventDefault(); if (web.trim()) attempt(async () => { await native.searchKey(web); setWeb(''); again() }) }}><input type="password" className="grow" aria-label="Ollama search key" placeholder="Paste an Ollama key" autoComplete="off" value={web} onChange={e => setWeb(e.target.value)} /><button disabled={!web.trim()}>Add</button></form>
          <p><button className="link" onClick={() => native.searchPage()}>Get a search key</button></p></>}</>}
    </section>
  )
}

function SettingsPage() {
  const [s, reload] = useData(() => api.settings(), [])
  const [login, check] = useData(() => native.atLogin(), [])
  const set = async (p: Partial<Settings>) => { await attempt(async () => { await api.setSettings(p); if (p.theme) await native.theme(p.theme); reload() }) }
  if (!s) return null
  return (
    <Page title="Settings">
      <Brains s={s} set={set} />
      <section><h2>Reminders</h2>
        <label className="row"><input type="checkbox" checked={s.remind} onChange={e => set({ remind: e.target.checked })} />Remind me each day if something is left</label>
        {s.remind && <div className="row wrap"><label className="row">At<input type="time" value={s.remindAt} onChange={e => { if (e.target.value) set({ remindAt: e.target.value, reminded: '' }) }} /></label><button onClick={() => attempt(async () => { await native.tryReminder(); toast('Reminder sent. If you saw nothing, allow Professor under Notifications in System Settings.') })}>Send one now</button></div>}
        <label className="row"><input type="checkbox" checked={!!login} onChange={e => attempt(async () => { await native.setAtLogin(e.target.checked); check() })} />Start Professor when I log in, so reminders always arrive</label>
        <p className="quiet">Reminders arrive while Professor is running. Closing the window keeps it running, and quitting stops it.</p></section>
      <section><h2>Cards</h2><label className="row">New cards each day<input type="number" min={0} max={200} value={s.newPerDay} onChange={e => set({ newPerDay: Math.max(0, Math.min(200, Math.round(+e.target.value) || 0)) })} /></label></section>
      <section><h2>Notebook</h2>
        <label className="row"><input type="checkbox" checked={s.recall} onChange={e => set({ recall: e.target.checked })} />Ask what I remember before opening the week’s rough notes</label>
        <label className="row"><input type="checkbox" checked={s.capture} onChange={e => { const on = e.target.checked; attempt(async () => { if (!await native.capture(on)) { toast('Another app already uses Control-Option-N, so the shortcut could not be turned on.'); return } await set({ capture: on }) }) }} />Save a quick thought from any app with Control-Option-N</label>
        <div className="row wrap"><p>{s.copies ? <>Copies of your notes are kept in <b>{s.copies.split('/').pop()}</b>.</> : 'Keep copies of your notes as ordinary files in a folder you choose.'}</p><button onClick={() => attempt(async () => { const to = await native.pickFolder(); if (to) { await set({ copies: to }); await api.copyNow(); reload(); toast('Your notes are copied') } })}>{s.copies ? 'Change folder' : 'Choose a folder'}</button>{s.copies && <><button onClick={() => attempt(async () => { await api.copyNow(); reload(); toast('Your notes are copied') })}>Copy now</button><button onClick={() => native.showCopies()}>Show</button><button className="link" onClick={() => set({ copies: '' })}>Stop copying</button></>}</div>
        {s.copies && <p className="quiet">Professor updates the copies every few minutes while it is running{s.copied ? `, last at ${new Date(s.copied).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}. Changes you make to a copy do not come back into Professor and are written over the next time that note changes.</p>}</section>
      <section><h2>Appearance</h2><Seg label="Appearance" value={s.theme} onChange={theme => set({ theme })} options={[['system', 'Match my Mac'], ['light', 'Light'], ['dark', 'Dark']]} /></section>
      <section><h2>Your data</h2><p>Your courses are stored on this Mac and backed up every day. When you look for a course, the subject goes to MIT's catalog, and Professor opens the course pages it finds. When you add a book, its title goes to Open Library, a free public book catalog, and so do your course subjects and any suggested books. {s.ai === 'local' ? 'The free model runs on this Mac, so your work never leaves it. Its searches go to free course catalogs, or to Ollama if you add a search key.' : 'Claude receives the subject, what you already know, the course material, any work you ask it to grade, and the titles of your books and courses when it catalogs a book or suggests what is next. It receives your notes only when you press Check my page, and then only that week’s.'} Keys are encrypted by your Mac.</p><button onClick={() => native.folder()}>Show the folder</button></section>
    </Page>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
