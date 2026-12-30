import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Notebook, Thought } from '../core/types.ts'
import { api, attempt, go, toast, useData, useEvent } from './api.ts'
import { Html } from './html.tsx'
import { Page, plural, Seg } from './ui.tsx'

type Tab = 'pages' | 'rough' | 'thoughts'
export function NotesPage({ tab }: { tab: Tab }) {
  const [q, setQ] = useState('')
  return (
    <Page title="Notebook">
      <div className="row wrap"><Seg<Tab> label="Kind of notes" value={tab} onChange={t => go('notes/' + t)} options={[['pages', 'Weekly pages'], ['rough', 'Rough notes'], ['thoughts', 'Quick thoughts']]} />{tab !== 'thoughts' && <input className="grow" type="search" aria-label="Search notes" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} />}</div>
      {tab === 'pages' ? q ? <Found q={q} /> : <Weekly /> : tab === 'rough' ? <Rough q={q} /> : <Thoughts />}
    </Page>
  )
}

function Found({ q }: { q: string }) {
  const [list] = useData(() => api.findPages(q), [q])
  if (!list) return null
  return list.length ? <div className="list">{list.map(p => <div className="line" key={p.courseId + ':' + p.week}><button onClick={() => go(`notebook/${p.courseId}/${p.week}`)}><b>{p.course}, week {p.week}</b><small>{p.text.slice(0, 160)}</small></button></div>)}</div> : <p className="quiet">No page matches.</p>
}
function Weekly() {
  const [list, again] = useData(() => api.notebook(), [])
  useEvent(e => { if (e.kind === 'pages' || e.kind === 'courses') again() })
  if (!list) return null
  if (!list.length) return <p className="lead">Each course gets a notebook with a page for every week. During the week you take rough notes beside each lecture and reading, then bring them together here in your own words.</p>
  return <>{list.map(n => <Weeks key={n.courseId} n={n} />)}</>
}
function Weeks({ n }: { n: Notebook }) {
  const [all, setAll] = useState(false), shown = n.weeks.filter(w => all || w.n <= Math.max(1, n.now) || w.written || w.rough > 0), current = n.finished ? 0 : Math.min(n.now, n.weeks.length)
  return (
    <section className="binder"><h2>{n.course}</h2>
      <div className="list">{shown.map(w => <div className={'line' + (w.n === current ? ' now' : '')} key={w.n}><button onClick={() => go(`notebook/${n.courseId}/${w.n}`)}><b>Week {w.n}. {w.title}</b><small>{w.written ? w.start : w.rough ? `${plural(w.rough, 'rough note')} to bring together` : 'Nothing yet'}</small></button><small>{w.n === current ? 'This week' : w.written ? 'Written' : ''}</small></div>)}</div>
      {shown.length < n.weeks.length && <button className="link" onClick={() => setAll(true)}>Show later weeks</button>}</section>
  )
}

function Rough({ q }: { q: string }) {
  const [course, setCourse] = useState(0), [courses] = useData(() => api.courses(), []), [list] = useData(() => api.notes(q, course || undefined), [q, course]), [books] = useData(() => api.learned(q), [q])
  if (!courses || !list || !books) return null
  const read = course ? [] : books, any = !!list.length || !!read.length, groups = [...new Set(list.map(n => n.courseId))].map(id => [id, list.filter(n => n.courseId === id)] as const)
  return (
    <>
      {courses.length > 1 && <select aria-label="Course" value={course} onChange={e => setCourse(+e.target.value)}><option value={0}>All courses</option>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>}
      {!any && (q || course ? <p className="quiet">No note matches.</p> : <p className="lead">Notes you write beside a lecture or reading are kept here, along with what you wrote about your books.</p>)}
      {groups.map(([id, l]) => <section key={id} className="notes"><h2>{l[0].course}</h2>{l.map(n => <article key={n.itemId}><header><h3>{n.title}</h3><small>Week {n.week}</small><button onClick={() => go('study/' + n.itemId)}>Open lesson</button></header><Html html={n.html} /></article>)}</section>)}
      {[...new Set(read.map(n => n.bookId))].map(id => { const l = read.filter(n => n.bookId === id); return <section key={'b' + id} className="notes"><div className="row"><h2>{l[0].book}</h2><button className="link" onClick={() => go('book/' + id)}>Open book</button></div>{l.map(n => <article key={n.id}>{n.spot && <small>{n.spot}</small>}<Html html={n.html} /></article>)}</section> })}
    </>
  )
}

function Thoughts() {
  const [list, again] = useData(() => api.thoughts(), []), [n] = useData(() => api.notebook(), []), [books] = useData(() => api.books(), []), [text, setText] = useState('')
  useEvent(e => { if (e.kind === 'thoughts') again() })
  if (!list || !n || !books) return null
  const add = () => attempt(async () => { await api.think(text); setText('') })
  const keep = (t: Thought, to: string, name: string) => attempt(async () => { await api.keepThought(t.id, to); toast(to === 'wish' ? 'Saved to Want to learn' : `Moved to ${name}`) })
  const drop = (t: Thought) => attempt(async () => { await api.dropThought(t.id, true); toast('Thought deleted', { label: 'Undo', run: () => attempt(() => api.dropThought(t.id, false)) }) })
  const places: [string, string][] = [...n.filter(c => !c.finished).map((c): [string, string] => { const w = c.weeks[Math.max(0, Math.min(c.now, c.weeks.length) - 1)]; return [`page:${c.courseId}:${w.n}`, `${c.course}, week ${w.n}`] }), ...books.filter(b => b.state !== 'want').map((b): [string, string] => [`book:${b.id}`, b.title])]
  return (
    <>
      <form className="row" onSubmit={e => { e.preventDefault(); if (text.trim()) add() }}><input className="grow" aria-label="Quick thought" placeholder="Write a thought to sort later" value={text} onChange={e => setText(e.target.value)} /><button className="primary" disabled={!text.trim()}>Save</button></form>
      {!list.length && <p className="quiet">Press Control-Option-N in any app to save a thought here while Professor is running.</p>}
      {!!list.length && <ul className="thoughts">{list.map(t => <li key={t.id}><div><p>{t.text}</p><small>{new Date(t.made).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></div>
        <select aria-label={`Move “${t.text.slice(0, 40)}”`} value="" onChange={e => keep(t, e.target.value, e.target.selectedOptions[0].text)}><option value="" disabled>Move to…</option><option value="wish">Want to learn</option>{places.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>
        <button className="icon" aria-label="Delete thought" title="Delete thought" onClick={() => drop(t)}><Trash2 size={15} /></button></li>)}</ul>}
    </>
  )
}

export function CapturePage() {
  const [text, setText] = useState('')
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') window.bridge.native('endCapture', []) }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  const save = async () => { if (!text.trim()) return; const r = await window.bridge.call('think', [text]); if (!r.error) { setText(''); window.bridge.native('endCapture', []) } }
  return <div className="capture"><textarea autoFocus aria-label="Quick thought" placeholder="What do you want to remember?" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save() } }} /><div className="row"><small className="grow">Return saves it. Escape closes.</small><button className="primary" disabled={!text.trim()} onClick={save}>Save</button></div></div>
}
