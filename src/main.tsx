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
  const [courses] = useData(() => api.courses(), []), [n] = useData(() => api.counts(), [])
  if (!t || !courses || !n) return null
  const due = n.fresh + n.learning + n.review
  const many = courses.length > 1, rows = (l: typeof t.week) => <ul className="items">{l.map(d => <Row key={d.item.id} item={d.item} mats={d.links} course={many ? d.course : undefined} again={again} />)}</ul>
  return (
    <Page title={new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}>
      {!courses.length && <div className="start"><p className="lead">Pick any subject and Professor will find real courses on it, with their lectures, readings, homework and exams.</p><button className="primary" onClick={() => go('find')}>Find a course</button></div>}
      {due > 0 && <div className="notice"><p>{plural(due, 'card')} to review</p><button className="primary" onClick={() => go('review')}>Review</button></div>}
      {!!t.late.length && <section><h2>To catch up on</h2>{rows(t.late)}</section>}
      {!!t.week.length && <section><h2>This week</h2>{rows(t.week)}</section>}
      {!!courses.length && !t.late.length && !t.week.length && !t.ahead.length && <p className="lead">Everything for this week is done.</p>}
      {t.ahead.map(a => <p key={a.id}><button className="link" onClick={() => go('course/' + a.id)}>{a.title}</button> starts {date(a.starts, true)}.</p>)}
    </Page>
  )
}

const money = (d: number) => d > 0 && d < 0.01 ? 'under $0.01' : `$${d.toFixed(2)}`
function SettingsPage() {
  const [on, again] = useData(() => native.connected(), [])
  const [s, reload] = useData(() => api.settings(), [])
  const [login, check] = useData(() => native.atLogin(), [])
  const [spent] = useData(() => api.spent(), [])
  const [key, setKey] = useState(''), [busy, setBusy] = useState(false)
  const set = (p: Partial<Settings>) => attempt(async () => { await api.setSettings(p); if (p.theme) await native.theme(p.theme); reload() })
  const connect = async () => { setBusy(true); await attempt(async () => { await native.connect(key); setKey(''); again(); toast('Claude is connected') }); setBusy(false) }
  if (on === undefined || !s) return null
  return (
    <Page title="Settings">
      <section><h2>Claude</h2>
        {on ? <div className="row"><p>Connected.</p><button onClick={() => attempt(async () => { await native.disconnect(); again() })}>Disconnect</button></div> : <>
          <p>Professor uses Claude Opus 5.6 to find courses and build your syllabus. You need an API key from the Claude Platform, which bills your account for what you use. This is separate from a Claude subscription.</p>
          <form className="row" onSubmit={e => { e.preventDefault(); if (key.trim() && !busy) connect() }}><input type="password" className="grow" aria-label="API key" placeholder="Paste your API key" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} /><button className="primary" disabled={!key.trim() || busy}>{busy ? 'Checking' : 'Connect'}</button></form>
          <p><button className="link" onClick={() => native.keyPage()}>Get an API key</button></p></>}
        {spent && <p className="quiet">Estimated cost so far: {money(spent.month)} this month, {money(spent.total)} in total.</p>}
      </section>
      <section><h2>Reminders</h2>
        <label className="row"><input type="checkbox" checked={s.remind} onChange={e => set({ remind: e.target.checked })} />Remind me each day if something is left</label>
        {s.remind && <div className="row wrap"><label className="row">At<input type="time" value={s.remindAt} onChange={e => { if (e.target.value) set({ remindAt: e.target.value, reminded: '' }) }} /></label><button onClick={() => attempt(async () => { await native.tryReminder(); toast('Reminder sent. If you saw nothing, allow Professor under Notifications in System Settings.') })}>Send one now</button></div>}
        <label className="row"><input type="checkbox" checked={!!login} onChange={e => attempt(async () => { await native.setAtLogin(e.target.checked); check() })} />Start Professor when I log in, so reminders always arrive</label>
        <p className="quiet">Reminders arrive while Professor is running. Closing the window keeps it running, and quitting stops it.</p></section>
      <section><h2>Cards</h2><label className="row">New cards each day<input type="number" min={0} max={200} value={s.newPerDay} onChange={e => set({ newPerDay: Math.max(0, Math.min(200, Math.round(+e.target.value) || 0)) })} /></label></section>
      <section><h2>Appearance</h2><Seg label="Appearance" value={s.theme} onChange={theme => set({ theme })} options={[['system', 'Match my Mac'], ['light', 'Light'], ['dark', 'Dark']]} /></section>
      <section><h2>Your data</h2><p>Your courses are stored on this Mac and backed up every day. When you look for a course, the subject goes to Claude and to the MIT catalog, and Professor opens the course pages it finds. Your key is encrypted by your Mac.</p><button onClick={() => native.folder()}>Show the folder</button></section>
    </Page>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
