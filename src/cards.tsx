import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import type { FactRow, Rating, Study } from '../core/types.ts'
import { api, attempt, go, toast, useData, useEvent } from './api.ts'
import { RichText } from './editor.tsx'
import { Face, Html } from './html.tsx'
import { Dialog, Page, plural, Seg } from './ui.tsx'

export type Draft = Pick<FactRow, 'kind' | 'front' | 'back' | 'quote' | 'spot' | 'courseId' | 'itemId'> & { id?: number }
const bare = (s: string) => s.replace(/\{\{c\d+::|\}\}/g, '')

export function CardForm({ draft, onDone, pick }: { draft: Draft; onDone: () => void; pick?: boolean }) {
  const [d, setD] = useState(draft), [busy, setBusy] = useState(false), [courses] = useData(() => api.courses(), [])
  const save = async () => { if (busy) return; setBusy(true); const ok = await attempt(() => api.saveFact(d)); setBusy(false); if (ok) { toast('Card saved'); onDone() } }
  const drop = () => attempt(async () => { await api.dropFact(d.id!, true); onDone(); toast('Card deleted', { label: 'Undo', run: () => attempt(() => api.dropFact(d.id!, false)) }) })
  return (
    <form className="cardform" onSubmit={e => { e.preventDefault(); save() }} onKeyDown={e => { if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); save() } }}>
      <Seg label="Kind of card" value={d.kind} onChange={kind => setD({ ...d, kind })} options={[['ask', 'Question and answer'], ['fill', 'Fill in the blank']]} />
      {pick && !d.itemId && courses && <label className="field">Course<select value={d.courseId} onChange={e => setD({ ...d, courseId: +e.target.value })}>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>}
      <div className="field">{d.kind === 'ask' ? 'Question' : 'Sentence'}<RichText key={d.kind} html={d.front} label={d.kind === 'ask' ? 'Question' : 'Sentence'} cloze={d.kind === 'fill'} autoFocus onChange={front => setD(x => ({ ...x, front }))} />{d.kind === 'fill' && <small>Select the words to hide, then press Hide.</small>}</div>
      <div className="field">{d.kind === 'ask' ? 'Answer' : 'Shown with the answer (optional)'}<RichText html={d.back} label={d.kind === 'ask' ? 'Answer' : 'Shown with the answer'} onChange={back => setD(x => ({ ...x, back }))} /></div>
      {d.quote && <small>From {d.quote}</small>}
      <div className="row">{d.id && <button type="button" className="icon danger" aria-label="Delete card" title="Delete card" onClick={drop}><Trash2 size={16} /></button>}<span className="grow" /><button type="button" onClick={onDone}>Cancel</button><button className="primary" disabled={busy}>Save card</button></div>
    </form>
  )
}

export function CardsPage({ open }: { open: number }) {
  const [q, setQ] = useState(''), [course, setCourse] = useState(0), [edit, setEdit] = useState<Draft | null>(null)
  const [courses] = useData(() => api.courses(), []), [list, again] = useData(() => api.facts({ q, courseId: course || undefined }), [q, course]), [n, count] = useData(() => api.counts(course || undefined), [course])
  useEvent(e => { if (e.kind === 'cards') { again(); count() } })
  useEffect(() => { const f = open && list?.find(x => x.id === open); if (f) { setEdit(f); history.replaceState(null, '', '#/cards') } }, [open, !!list])
  if (!courses || !list || !n) return null
  const due = n.fresh + n.learning + n.review
  return (
    <Page title="Cards" side={<div className="row"><button disabled={!courses.length} onClick={() => setEdit({ kind: 'ask', front: '', back: '', quote: '', spot: '', courseId: course || courses[0].id, itemId: null })}><Plus size={15} />New card</button><button className="primary" disabled={!due} onClick={() => go('review' + (course ? '/' + course : ''))}>{due ? `Review ${plural(due, 'card')}` : 'Nothing to review'}</button></div>}>
      {!list.length && !q && !course ? <p className="lead">Make cards while you watch and read. Each one comes back for review on the day you are about to forget it.</p> : <>
        <div className="row"><input className="grow" type="search" aria-label="Search cards" placeholder="Search cards" value={q} onChange={e => setQ(e.target.value)} />{courses.length > 1 && <select aria-label="Course" value={course} onChange={e => setCourse(+e.target.value)}><option value={0}>All courses</option>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>}</div>
        {list.length ? <div className="list">{list.map(f => <div className="line" key={f.id}><button onClick={() => setEdit(f)}><Html html={bare(f.front)} /><small>{[f.course, f.item].filter(Boolean).join(', ')}</small></button><small>{f.due}</small></div>)}</div> : <p className="quiet">No card matches.</p>}</>}
      {edit && <Dialog wide title={edit.id ? 'Edit card' : 'New card'} onClose={() => setEdit(null)}><CardForm pick draft={edit} onDone={() => setEdit(null)} /></Dialog>}
    </Page>
  )
}

const NAMES: [Rating, string][] = [[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']]
export function ReviewPage({ course }: { course: number }) {
  const [s, setS] = useState<Study>(), [shown, setShown] = useState(false), [edit, setEdit] = useState(false), live = useRef(false), began = useRef(0), busy = useRef(false), done = useRef(0)
  const reveal = (v: boolean) => { live.current = v; setShown(v) }
  const load = useCallback(async (prefer?: number) => { const n = await attempt(() => api.study(course || undefined, prefer)); if (n) { setS(n); reveal(false); began.current = Date.now() } }, [course])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (!s?.waitUntil) return; const t = setTimeout(load, Math.max(1000, s.waitUntil - Date.now() - 20 * 60000 + 500)); return () => clearTimeout(t) }, [s])
  const once = async (f: () => Promise<unknown>) => { if (busy.current) return; busy.current = true; try { await f() } finally { busy.current = false } }
  const c = s?.next
  const rate = (r: Rating) => once(async () => { if (!c || !live.current) return; if (await attempt(async () => { await api.answer(c.card.id, r, Date.now() - began.current); return true })) { done.current++; await load() } })
  const undo = () => once(async () => { const id = await attempt(() => api.undo()); if (id) { done.current = Math.max(0, done.current - 1); await load(id) } })
  useLayoutEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || (e.target as HTMLElement).closest('input, textarea, [contenteditable=true]')) return
      const k = e.key.toLowerCase(), act = (fn: () => unknown) => { e.preventDefault(); if (!e.repeat) fn() }
      if (e.metaKey) { if (k === 'z' && !e.shiftKey) act(undo); return }
      if (e.ctrlKey || e.altKey) return
      if (k === ' ' || k === 'enter' && !(e.target as HTMLElement).closest('button')) act(() => shown ? rate(3) : c && reveal(true))
      else if (/^[1-4]$/.test(k) && shown) act(() => rate(+k as Rating))
      else if (k === 'e' && c) act(() => setEdit(true))
      else if (k === 'escape') act(() => go('cards'))
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  })
  if (!s) return null
  const left = s.counts.fresh + s.counts.learning + s.counts.review
  return (
    <div className="review">
      <header><button className="icon" aria-label="Back to cards" title="Back to cards" onClick={() => go('cards')}><ArrowLeft size={17} /></button><span className="grow clip quiet">{c?.fact.course}</span><span className="quiet">{left ? `${left} left` : ''}</span></header>
      {c ? <>
        <div className="board" onClick={() => { if (!shown && !getSelection()?.toString()) reveal(true) }}><Face fact={c.fact} ord={c.card.ord} answer={shown} />{shown && c.fact.itemId && <p className="origin">From <button className="link" onClick={() => go(`study/${c.fact.itemId}/${c.fact.spot || 0}`)}>{c.fact.quote || c.fact.item}</button></p>}</div>
        <footer><div className="row"><button className="icon" aria-label="Undo" title="Undo (⌘Z)" disabled={!s.undo} onClick={undo}><Undo2 size={17} /></button><button className="icon" aria-label="Edit card" title="Edit (E)" onClick={() => setEdit(true)}><Pencil size={16} /></button></div>
          {shown ? <div className="rate">{NAMES.map(([r, n]) => <button key={r} onClick={() => rate(r)}><small>{c.previews[r]}</small>{n}<kbd>{r}</kbd></button>)}</div> : <button className="primary show" onClick={() => reveal(true)}>Show answer<kbd>space</kbd></button>}<span /></footer>
        {edit && <Dialog wide title="Edit card" onClose={() => setEdit(false)}><CardForm draft={c.fact} onDone={() => { setEdit(false); load(c.card.id) }} /></Dialog>}
      </> : <div className="over"><h1>{s.waitUntil ? 'Short break' : 'You are caught up'}</h1><p>{s.waitUntil ? `The next card comes back at ${new Date(s.waitUntil).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : done.current ? `${plural(done.current, 'card')} reviewed.` : 'No cards are due right now.'}</p><div className="row">{s.undo && <button onClick={undo}>Undo last answer</button>}<button className="primary" onClick={() => go('today')}>Go to Dashboard</button></div></div>}
    </div>
  )
}
