import { useLayoutEffect, useRef, useState } from 'react'
import { Compass } from 'lucide-react'
import type { Dot } from '../core/types.ts'
import { api, attempt, go, toast, useData, useEvent } from './api.ts'
import { Html } from './html.tsx'
import { rich } from '../core/rich.ts'
import { Page, plural, Seg } from './ui.tsx'

type Tab = 'map' | 'weak'
export function ProgressPage({ tab }: { tab: Tab }) {
  return <Page title="Progress"><div><Seg<Tab> label="Progress" value={tab} onChange={t => go('progress/' + t)} options={[['map', 'Knowledge map'], ['weak', 'Weak spots']]} /></div>{tab === 'map' ? <Map /> : <Weak />}</Page>
}

function Map() {
  const [a, again] = useData(() => api.atlas(), []), [wishes, rewish] = useData(() => api.wishes(), []), [on, setOn] = useState(''), box = useRef<HTMLDivElement>(null), [wide, setWide] = useState(0)
  useEvent(e => { if (e.kind === 'books' || e.kind === 'courses') again(); if (e.kind === 'ideas') rewish() })
  useLayoutEffect(() => { const el = box.current; if (!el) return; const r = new ResizeObserver(() => setWide(el.clientWidth)); r.observe(el); return () => r.disconnect() }, [!!a?.dots.length])
  if (!a || !wishes) return null
  if (!a.dots.length) return <p className="lead">Your courses and books appear here as a map, grouped by subject, with lines between the ones that connect.</p>
  const k = wide ? Math.max(0.62, Math.min(1, wide / a.width)) : 1, at = new globalThis.Map(a.dots.map(d => [d.key, d])), mine = a.ties.filter(t => t.a === on || t.b === on), lit = new Set(mine.flatMap(t => [t.a, t.b])), open = (d: Dot) => d.kind === 'shelf' ? go('books/' + encodeURIComponent(d.shelf)) : go(`${d.kind}/${d.id}`)
  return (
    <>
      <div className="atlas" ref={box}><div style={{ width: a.width * k, height: a.height * k }}><div className="sky" style={{ width: a.width, height: a.height, scale: String(k) }}>
        <svg width={a.width} height={a.height} aria-hidden>{a.dots.filter(d => d.kind !== 'shelf').map(d => { const h = at.get('shelf:' + d.shelf)!; return <line key={d.key} x1={h.x} y1={h.y} x2={d.x} y2={d.y} /> })}{a.ties.map(t => { const x = at.get(t.a)!, y = at.get(t.b)!; return <line key={t.a + t.b} className={'tie' + (t.a === on || t.b === on ? ' lit' : '')} x1={x.x} y1={x.y} x2={y.x} y2={y.y} /> })}</svg>
        {a.dots.map(d => <button key={d.key} className={`dot ${d.kind}${d.note === 'Want to read' ? ' want' : ''}${on && lit.size && !lit.has(d.key) ? ' dim' : ''}`} style={{ left: d.x, top: d.y }} title={d.title} onMouseEnter={() => setOn(d.key)} onMouseLeave={() => setOn('')} onFocus={() => setOn(d.key)} onBlur={() => setOn('')} onClick={() => open(d)}><b>{d.title}</b>{d.note && <small>{d.note}</small>}</button>)}
      </div></div></div>
      <p className="quiet caption" aria-live="polite">{mine.length ? mine.map(t => `${at.get(t.a === on ? t.b : t.a)!.title}: ${t.why || 'connected'}`).slice(0, 3).join('. ') : a.ties.length ? 'Solid lines show connections. Point at a course or book to see why they connect.' : 'Lines appear when you link lessons and books in your notes with @, or when a cataloged book connects to a course.'}</p>
      {!!a.near.length && <section><h2>Next to what you know</h2><div className="row wrap">{a.near.map(n => <button key={n.shelf} title={`Next to ${n.from}`} onClick={() => go('find/' + encodeURIComponent(n.shelf))}><Compass size={14} />{n.shelf}</button>)}</div></section>}
      {!!wishes.length && <section><h2>Want to learn</h2><div className="row wrap">{wishes.map(w => <button key={w.id} title={w.why || undefined} onClick={() => go('find/' + encodeURIComponent(w.subject))}>{w.subject}</button>)}</div></section>}
    </>
  )
}

function Weak() {
  const [list, again] = useData(() => api.weak(), [])
  useEvent(e => { if (e.kind === 'work' || e.kind === 'cards') again() })
  if (!list) return null
  if (!list.length) return <p className="lead">Questions you miss and cards you keep forgetting are gathered here by topic, with the lesson to go back to.</p>
  const clear = (key: string) => attempt(async () => { await api.clear(key, true); again(); toast('Taken off the list', { label: 'Undo', run: () => attempt(async () => { await api.clear(key, false); again() }) }) })
  return <>{list.map(w => (
    <section className="weak" key={w.courseId + ':' + w.week}><h2>{w.title || `Week ${w.week}`}</h2><small>{w.course}, week {w.week}. {[w.questions.length ? plural(w.questions.length, 'missed question') : '', w.cards.length ? plural(w.cards.length, 'card') + ' you keep forgetting' : ''].filter(Boolean).join(' and ')}</small>
      {!!w.lessons.length && <p className="row wrap"><span>Go back to</span>{w.lessons.map(l => <button key={l.id} onClick={() => go('study/' + l.id)}>{l.title}</button>)}</p>}
      <ul>{w.questions.map(q => <li key={q.key}><div><Html html={rich(q.question || q.label)} />{q.why && <Html className="quiet" html={rich(q.why)} />}<small>From <button className="link" onClick={() => go('study/' + q.itemId)}>{q.from}</button></small></div><button onClick={() => clear(q.key)}>I know this now</button></li>)}
        {w.cards.map(c => <li key={'c' + c.id}><div><p>{c.front}</p><small>Forgotten {plural(c.lapses, 'time')}</small></div><button onClick={() => go('cards/' + c.id)}>Open card</button></li>)}</ul></section>))}</>
}
