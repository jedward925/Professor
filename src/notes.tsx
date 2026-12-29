import { useState } from 'react'
import { api, go, useData } from './api.ts'
import { Html } from './html.tsx'
import { Page } from './ui.tsx'

export function NotesPage() {
  const [q, setQ] = useState(''), [course, setCourse] = useState(0)
  const [courses] = useData(() => api.courses(), []), [list] = useData(() => api.notes(q, course || undefined), [q, course])
  if (!courses || !list) return null
  const groups = [...new Set(list.map(n => n.courseId))].map(id => [id, list.filter(n => n.courseId === id)] as const)
  return (
    <Page title="Notes">
      {!list.length && !q && !course ? <p className="lead">Notes you write beside a lecture or reading are kept here, in the order of the course.</p> : <div className="row"><input className="grow" type="search" aria-label="Search notes" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} />{courses.length > 1 && <select aria-label="Course" value={course} onChange={e => setCourse(+e.target.value)}><option value={0}>All courses</option>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>}</div>}
      {(!!q || !!course) && !list.length && <p className="quiet">No note matches.</p>}
      {groups.map(([id, l]) => <section key={id} className="notes"><h2>{l[0].course}</h2>{l.map(n => <article key={n.itemId}><header><h3>{n.title}</h3><small>Week {n.week}</small><button onClick={() => go('study/' + n.itemId)}>Open lesson</button></header><Html html={n.html} /></article>)}</section>)}
    </Page>
  )
}
