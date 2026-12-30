import { useState } from 'react'
import { GraduationCap, Play } from 'lucide-react'
import type { Due } from '../core/core.ts'
import type { CourseCard } from '../core/types.ts'
import { api, attempt, go, toast, useData, useEvent } from './api.ts'
import { AddBook, Cover } from './books.tsx'
import { date, KindIcon, kindName, Page, plural, time } from './ui.tsx'

const HUES = ['#8a2433', '#1c6787', '#3b6a34', '#704a9c', '#a84a12', '#2d5cab', '#9c3672', '#59626e']
export const hue = (id: number) => ({ '--hue': HUES[id % HUES.length] }) as React.CSSProperties

function Tile({ c }: { c: CourseCard }) {
  const done = c.total > 0 && c.done === c.total
  return (
    <article className="tile" style={hue(c.id)}>
      <button className="banner" aria-label={`Open ${c.title}`} onClick={() => go('course/' + c.id)}><span>{done ? 'Finished' : c.week ? `Week ${c.week} of ${c.weeks}` : `Starts ${date(c.starts)}`}</span></button>
      <div>
        <h2><button className="link" onClick={() => go('course/' + c.id)}>{c.title}</button></h2>
        <small>{c.school}</small>
        <progress value={c.done} max={c.total} aria-label={`${c.done} of ${c.total} done`} />
        {c.nextId ? <p><span className="quiet">Next: </span><button className="link" onClick={() => go('study/' + c.nextId)}>{c.next}</button></p> : <p className="quiet">Everything is done</p>}
      </div>
    </article>
  )
}

function Todo({ title, list, late, again }: { title: string; list: Due[]; late?: boolean; again: () => void }) {
  const [all, setAll] = useState(false)
  const check = (d: Due) => attempt(async () => { await api.check(d.item.id, true); again(); toast(`${d.item.title} is done`, { label: 'Undo', run: () => attempt(async () => { await api.check(d.item.id, false); again() }) }) })
  return (
    <section><h3>{title}</h3>
      <ul className="todo">{(all ? list : list.slice(0, 6)).map(d => (
        <li key={d.item.id} style={hue(d.courseId)}><KindIcon kind={d.item.kind} />
          <div><button className="link" onClick={() => go('study/' + d.item.id)}>{d.item.title}</button><b>{d.course}</b><small>{kindName(d.item.kind)}, {time(d.item.minutes)}. <span className={late ? 'late' : ''}>{late ? 'Was due' : 'Due'} {date(d.item.due)}</span></small></div>
          <input type="checkbox" checked={false} aria-label={`${d.item.title} is done`} onChange={() => check(d)} /></li>))}</ul>
      {list.length > 6 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </section>
  )
}

export function Dashboard() {
  const [t, againT] = useData(() => api.today(), []), [courses, againC] = useData(() => api.courses(), []), [n, recount] = useData(() => api.counts(), []), [open, reopen] = useData(() => api.waiting(), []), [grades, regrade] = useData(() => api.recent(), []), [books, rebook] = useData(() => api.books(), []), [add, setAdd] = useState(false)
  const again = () => { againT(); againC() }
  useEvent(e => { if (e.kind === 'work') { reopen(); regrade(); again() } else if (e.kind === 'books') rebook(); else if (e.kind === 'courses') again(); else if (e.kind === 'cards') recount() })
  const [last] = useData(() => api.resume(), [])
  if (!t || !courses || !n || !open || !grades || !books || last === undefined) return null
  const taking = courses.filter(c => !c.finished), finished = courses.filter(c => c.finished), shown = [...books].sort((a, b) => +(b.state === 'reading') - +(a.state === 'reading'))
  const due = n.fresh + n.learning + n.review, calm = !due && !open.length && !t.late.length && !t.week.length
  return (
    <div className={courses.length ? 'dash' : 'dash alone'}>
      <Page title="Dashboard" side={<div className="row"><span className="quiet">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</span></div>}>
        {last && <button className="resume" style={hue(last.courseId)} onClick={() => go(`study/${last.itemId}/${last.part}`)}><Play size={18} fill="currentColor" /><span><b>{last.fresh ? 'Up next' : 'Continue'}: {last.title}</b><small>{[last.course, last.spot && `you stopped at ${last.spot}`].filter(Boolean).join(', ')}</small></span></button>}
        {courses.length ? <>{!!taking.length && <div className="tiles">{taking.map(c => <Tile key={c.id} c={c} />)}</div>}{!!finished.length && <section className="done-row"><h2>Finished courses</h2><ul>{finished.map(c => <li key={c.id} style={hue(c.id)}><button onClick={() => go('course/' + c.id)}><GraduationCap size={18} /><span><b>{c.title}</b><small>{[`Finished ${date(c.finished)}`, c.score === null ? '' : `${Math.round(c.score)}%`].filter(Boolean).join(', ')}. See where to go next</small></span></button></li>)}</ul></section>}</>
          : <div className="start"><p className="lead">Pick any subject and Professor will find real courses on it, with their lectures, readings, homework and exams.</p><button className="primary" onClick={() => go('find')}>Find a course</button></div>}
        <section className="shelfrow"><div className="top"><h2>Books</h2><div className="row">{!!books.length && <button className="link" onClick={() => go('books')}>See all {books.length}</button>}<button onClick={() => setAdd(true)}>Add a book</button></div></div>
          {books.length ? <ul className="covers">{shown.slice(0, 6).map(b => <li key={b.id}><button onClick={() => go('book/' + b.id)}><Cover b={b} /><b>{b.title}</b><small>{b.state === 'reading' ? 'Reading now' : b.state === 'want' ? 'Want to read' : b.shelf}</small></button></li>)}</ul> : <p className="quiet">Add a book you have read or want to read, and keep what you learn from it.</p>}</section>
        {add && <AddBook onClose={() => setAdd(false)} />}
      </Page>
      {!!courses.length && <aside aria-label="To do"><h2>To do</h2>
        {calm && <p className="quiet">Everything for this week is done.</p>}
        {due > 0 && <div className="nudge"><p>{plural(due, 'card')} to review</p><button className="primary" onClick={() => go('review')}>Review</button></div>}
        {open.map(w => <div className="nudge" key={w.itemId}><p>{w.state === 'running' ? `${w.title} is in progress` : `${w.title} is turned in and needs a grade`}{courses.length > 1 && <small> {w.course}</small>}</p><button onClick={() => go('study/' + w.itemId)}>{w.state === 'running' ? 'Continue' : 'Look at the grade'}</button></div>)}
        {!!t.late.length && <Todo title="To catch up on" list={t.late} late again={again} />}
        {!!t.week.length && <Todo title="This week" list={t.week} again={again} />}
        {!!grades.length && <section><h3>Recent grades</h3><ul className="todo marks">{grades.map(g => <li key={g.itemId} style={hue(g.courseId)}><div><button className="link" onClick={() => go('study/' + g.itemId)}>{g.title}</button><b>{g.course}</b></div><strong>{g.percent}%</strong></li>)}</ul></section>}
      </aside>}
    </div>
  )
}
