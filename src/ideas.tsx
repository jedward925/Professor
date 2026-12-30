import { LoaderCircle, X } from 'lucide-react'
import type { NextBook, NextCourse } from '../core/types.ts'
import { api, attempt, go, native, toast, useData, useEvent } from './api.ts'
import { Thumb } from './books.tsx'

export const stars = (rating: number, raters: number) => !raters ? 'No public ratings yet' : `${rating.toFixed(1)} out of 5 from ${raters.toLocaleString()} ${raters === 1 ? 'reader' : 'readers'}`
const KIND: Record<NextCourse['kind'], string> = { deeper: 'Goes deeper', applied: 'Puts it to use', nearby: 'Neighboring subject' }

export function Next({ of, title, button, only }: { of: string; title: string; button: string; only?: 'books' }) {
  const [i, again] = useData(() => api.ideas(of), [of]), [ai] = useData(() => native.ai(), [])
  useEvent(e => { if (e.kind === 'ideas') again() })
  if (i === undefined || !ai) return null
  const any = !!i && (i.books.length > 0 || !only && i.courses.length > 0)
  const ask = () => attempt(() => api.advise(of)), drop = (kind: 'courses' | 'books', name: string) => attempt(() => api.dropIdea(of, kind, name))
  const save = (c: NextCourse) => attempt(async () => { await api.wish(c.subject, c.why); await api.dropIdea(of, 'courses', c.subject); toast(`Saved ${c.subject} to Want to learn`) })
  const want = (b: NextBook) => attempt(async () => { const { why: _, assigned: __, ...hit } = b; const r = await api.addBook(hit, 'want'); await api.dropIdea(of, 'books', b.title); toast(`Added ${b.title} to Want to read`, { label: 'Open', run: () => go('book/' + r.id) }) })
  const cost = ai.use === 'claude' ? ' With Claude this costs about 3 to 5 cents.' : ''
  return (
    <section className="next"><div className="top"><h2>{title}</h2>{i && !i.busy && any && ai.ready && <button className="link" onClick={ask} title={cost.trim()}>Suggest again</button>}</div>
      {i?.busy ? <div className="row" role="status"><LoaderCircle size={16} className="spin" /><span>Choosing suggestions and looking up what readers thought of each book</span><button onClick={() => api.stopAdvise(of)}>Stop</button></div> : <>
        {i?.error && <p className="quiet">{i.error}</p>}
        {!any && <div className="start"><p className="quiet">{i && !i.error && i.at > 0 && `Nothing new turned up that is not already on your ${only ? 'shelf' : 'lists'}. `}{ai.ready ? `Professor looks at what you have studied and read, then suggests ${only ? 'books' : 'courses and books'} that build on it.${cost}` : 'Connect an AI in Settings to get suggestions.'}</p><button disabled={!ai.ready} onClick={ask}>{button}</button></div>}
        {!only && !!i?.courses.length && <><h3>Courses</h3><ul className="nexts">{i.courses.map(c => <li key={c.subject}><div><small className="tagline">{KIND[c.kind]}</small><b>{c.subject}</b><p>{c.why}</p><div className="row"><button onClick={() => go('find/' + encodeURIComponent(c.subject))}>Find courses</button><button className="link" onClick={() => save(c)}>Save for later</button></div></div><button className="icon" aria-label={`Not interested in ${c.subject}`} title="Not interested" onClick={() => drop('courses', c.subject)}><X size={15} /></button></li>)}</ul></>}
        {!!i?.books.length && <>{!only && <h3>Books</h3>}<ul className="nexts books">{i.books.map(b => <li key={b.key}><Thumb hit={b} /><div><b>{b.title}</b><small>{[b.author, b.year || ''].filter(Boolean).join(', ')}</small><small className={b.raters >= 10 ? 'rated' : ''}>{stars(b.rating, b.raters)}</small>{b.why && <p>{b.why}</p>}{!!b.assigned.length && <small>Assigned in {b.assigned.join('; ')}</small>}
          <div className="row"><button onClick={() => want(b)}>Want to read</button><button className="link" onClick={() => native.visit('https://bookshop.org/search?keywords=' + encodeURIComponent(`${b.title} ${b.author.split(',')[0]}`))}>Buy</button><button className="link" onClick={() => native.visit('https://openlibrary.org' + b.key)}>Borrow or preview</button></div></div><button className="icon" aria-label={`Not interested in ${b.title}`} title="Not interested" onClick={() => drop('books', b.title)}><X size={15} /></button></li>)}</ul><small>Ratings come from Open Library readers. Textbooks often have only a few.</small></>}</>}
    </section>
  )
}
