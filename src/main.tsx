import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CalendarDays, GraduationCap, Layers, NotebookPen, Search, Settings as Gear } from 'lucide-react'
import type { Settings } from '../core/core.ts'
import { api, attempt, go, native, setToaster, toast, useData, useEvent, useRoute } from './api.ts'
import { CardsPage, ReviewPage } from './cards.tsx'
import { NotesPage } from './notes.tsx'
import { StudyPage } from './study.tsx'
import { FindPage, SearchPage } from './find.tsx'
import { CoursePage, CoursesPage, Row } from './course.tsx'
import { date, Page, plural, Seg } from './ui.tsx'
import './style.css'

const NAV = [['today', 'Today', CalendarDays], ['courses', 'Courses', GraduationCap], ['cards', 'Cards', Layers], ['notes', 'Notes', NotebookPen], ['find', 'Find a course', Search]] as const

function App() {
  const [page, arg, part, where] = useRoute()
  const [note, setNote] = useState<{ m: string; act?: { label: string; run: () => void }; bad?: boolean } | null>(null), timer = useRef(0)
  useEffect(() => {
    setToaster((m, act, bad) => { clearTimeout(timer.current); setNote({ m, act, bad }); timer.current = window.setTimeout(() => setNote(null), bad ? 9000 : 5000) })
    window.bridge.onMenu(c => { if (!document.querySelector('dialog[open]')) go(c) })
  }, [])
  useEvent(e => { if (e.kind === 'search' && !location.hash.endsWith('search/' + e.id)) attempt(async () => { const s = await api.search(e.id); if (s.state === 'done') toast(`Finished searching for ${s.subject}`, { label: 'Open', run: () => go('search/' + e.id) }) }) })
  const bubble = <div className="toasts" role="status" popover="manual" ref={el => { if (el && note) { try { el.hidePopover() } catch {} el.showPopover() } }}>{note && <div className={note.bad ? 'bad' : ''}>{note.m}{note.act && <button onClick={() => { const a = note.act!; setNote(null); a.run() }}>{note.act.label}</button>}</div>}</div>
  if (page === 'study') return <><StudyPage key={arg} id={+arg} part={+part || 0} where={where ?? ''} />{bubble}</>
  const here = page === 'course' ? 'courses' : page === 'search' ? 'find' : page === 'review' ? 'cards' : page
  return (
    <>
      <aside className="rail"><div className="brand">Professor</div>
        <nav aria-label="Main">{NAV.map(([id, n, I]) => <button key={id} aria-current={here === id ? 'page' : undefined} onClick={() => go(id)}><I size={18} strokeWidth={1.75} />{n}</button>)}</nav>
        <button className="bottom" aria-current={here === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Gear size={18} strokeWidth={1.75} />Settings</button></aside>
      <main key={page + (arg ?? '')}>{page === 'find' ? <FindPage /> : page === 'search' ? <SearchPage id={+arg} /> : page === 'courses' ? <CoursesPage /> : page === 'course' ? <CoursePage id={+arg} /> : page === 'cards' ? <CardsPage /> : page === 'review' ? <ReviewPage course={+arg || 0} /> : page === 'notes' ? <NotesPage /> : page === 'settings' ? <SettingsPage /> : <TodayPage />}</main>
      {bubble}
    </>
  )
}

function TodayPage() {
  const [t, again] = useData(() => api.today(), [])
  const [courses] = useData(() => api.courses(), []), [n] = useData(() => api.counts(), []), [open, reopen] = useData(() => api.waiting(), [])
  useEvent(e => { if (e.kind === 'work') { reopen(); again() } })
  if (!t || !courses || !n || !open) return null
  const due = n.fresh + n.learning + n.review
  const many = courses.length > 1, rows = (l: typeof t.week) => <ul className="items">{l.map(d => <Row key={d.item.id} item={d.item} mats={d.links} course={many ? d.course : undefined} again={again} />)}</ul>
  return (
    <Page title={new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}>
      {!courses.length && <div className="start"><p className="lead">Pick any subject and Professor will find real courses on it, with their lectures, readings, homework and exams.</p><button className="primary" onClick={() => go('find')}>Find a course</button></div>}
      {due > 0 && <div className="notice"><p>{plural(due, 'card')} to review</p><button className="primary" onClick={() => go('review')}>Review</button></div>}
      {open.map(w => <div className="notice" key={w.itemId}><p>{w.state === 'running' ? `${w.title} is in progress` : `${w.title} is turned in and needs a grade`}{many && <small> {w.course}</small>}</p><button onClick={() => go('study/' + w.itemId)}>{w.state === 'running' ? 'Continue' : 'Look at the grade'}</button></div>)}
      {!!t.late.length && <section><h2>To catch up on</h2>{rows(t.late)}</section>}
      {!!t.week.length && <section><h2>This week</h2>{rows(t.week)}</section>}
      {!!courses.length && !t.late.length && !t.week.length && !t.ahead.length && <p className="lead">Everything for this week is done.</p>}
      {t.ahead.map(a => <p key={a.id}><button className="link" onClick={() => go('course/' + a.id)}>{a.title}</button> starts {date(a.starts, true)}.</p>)}
    </Page>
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
      <section><h2>Appearance</h2><Seg label="Appearance" value={s.theme} onChange={theme => set({ theme })} options={[['system', 'Match my Mac'], ['light', 'Light'], ['dark', 'Dark']]} /></section>
      <section><h2>Your data</h2><p>Your courses are stored on this Mac and backed up every day. When you look for a course, the subject goes to MIT's catalog, and Professor opens the course pages it finds. {s.ai === 'local' ? 'The free model runs on this Mac, so your work never leaves it. Its searches go to free course catalogs, or to Ollama if you add a search key.' : 'Claude receives the subject, the course material, and any work you ask it to grade.'} Keys are encrypted by your Mac.</p><button onClick={() => native.folder()}>Show the folder</button></section>
    </Page>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
