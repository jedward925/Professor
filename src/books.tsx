import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { SHELVES } from '../core/shelves.ts'
import type { BookHit, BookInput, Learned, LibBook, Shelved } from '../core/types.ts'
import { api, attempt, go, native, toast, useData, useEvent } from './api.ts'
import { RichText } from './editor.tsx'
import { Html } from './html.tsx'
import { Next, stars } from './ideas.tsx'
import { Dialog, Page, plural, Seg } from './ui.tsx'

const INKS = ['#5d2530', '#20505f', '#33532e', '#54407a', '#7a3d16', '#2c4a80', '#74304f', '#454d57']
export function Cover({ b }: { b: Pick<LibBook, 'title' | 'author' | 'cover' | 'shelf'> }) {
  return b.cover ? <img className="cover-art" src={'/files/' + b.cover} alt="" /> : <span className="cover-art plain" aria-hidden style={{ background: INKS[Math.max(0, SHELVES.indexOf(b.shelf as never)) % INKS.length] }}><b>{b.title}</b><small>{b.author}</small></span>
}
const LISTS: [Shelved, string][] = [['want', 'Want to read'], ['reading', 'Reading now'], ['read', 'Read']]
export function Thumb({ hit }: { hit: BookHit }) {
  const [src] = useData(() => hit.cover ? api.thumb(hit.cover) : Promise.resolve(''), [hit.cover])
  return src ? <img className="cover-art" src={src} alt="" /> : <span className="cover-art plain" aria-hidden />
}

export function AddBook({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(''), [hits, setHits] = useState<BookHit[] | null>(null), [busy, setBusy] = useState(false), [hand, setHand] = useState(false), seq = useRef(0), [state, setState] = useState<Shelved>('read')
  const look = async () => { const k = ++seq.current; setBusy(true); const r = await attempt(() => api.lookUp(q)); if (k !== seq.current) return; setBusy(false); if (r) setHits(r) }
  const add = (b: BookHit | BookInput) => attempt(async () => { const r = await api.addBook(b, state); onClose(); go('book/' + r.id); if (!r.fresh) toast('This book is already on your shelf') })
  if (hand) return <Details title="Add a book by hand" book={{ title: q, author: '', year: 0, pages: 0, shelf: 'General', topics: [] }} label="Add book" onClose={onClose} onSave={add} />
  return (
    <Dialog wide title="Add a book" onClose={onClose} footer={<><span className="grow quiet">Not listed?</span><button onClick={() => setHand(true)}>Add it by hand</button></>}>
      <div><Seg label="Which list" value={state} onChange={setState} options={[['read', 'I have read it'], ['reading', 'Reading it now'], ['want', 'Want to read']]} /></div>
      <form className="row" onSubmit={e => { e.preventDefault(); if (q.trim()) look() }}><input autoFocus type="search" className="grow" aria-label="Title, author or ISBN" placeholder="Title, author or ISBN" value={q} onChange={e => setQ(e.target.value)} /><button className="primary" disabled={!q.trim() || busy}>{busy ? 'Looking' : 'Look it up'}</button></form>
      {hits && (hits.length ? <ul className="hits">{hits.map(h => <li key={h.key}><button onClick={() => add(h)}><Thumb hit={h} /><span><b>{h.title}</b><small>{[h.author, h.year || ''].filter(Boolean).join(', ')}</small>{h.raters > 0 && <small>{stars(h.rating, h.raters)}</small>}</span></button></li>)}</ul> : <p className="quiet">No book matches. Try fewer words, or add it by hand.</p>)}
    </Dialog>
  )
}

function Details({ title, book, label, onClose, onSave }: { title: string; book: BookInput; label: string; onClose: () => void; onSave: (b: BookInput) => void }) {
  const [b, setB] = useState(book), [topics, setTopics] = useState(book.topics.join(', ')), id = 'book-details'
  return (
    <Dialog title={title} onClose={onClose} footer={<><button onClick={onClose}>Cancel</button><button className="primary" form={id} disabled={!b.title.trim()}>{label}</button></>}>
      <form id={id} className="cardform" onSubmit={e => { e.preventDefault(); onSave({ ...b, topics: topics.split(',') }) }}>
        <label className="field">Title<input value={b.title} onChange={e => setB({ ...b, title: e.target.value })} /></label>
        <label className="field">Author<input value={b.author} onChange={e => setB({ ...b, author: e.target.value })} /></label>
        <div className="row"><label className="field">Year<input type="number" min={0} max={9999} value={b.year || ''} onChange={e => setB({ ...b, year: +e.target.value })} /></label><label className="field">Pages<input type="number" min={0} value={b.pages || ''} onChange={e => setB({ ...b, pages: +e.target.value })} /></label>
          <label className="field grow">Subject<select value={b.shelf} onChange={e => setB({ ...b, shelf: e.target.value })}>{SHELVES.map(s => <option key={s}>{s}</option>)}</select></label></div>
        <label className="field">Topics, separated by commas<input value={topics} onChange={e => setTopics(e.target.value)} /></label>
      </form>
    </Dialog>
  )
}

export function BooksPage({ find }: { find: string }) {
  const [q, setQ] = useState(find), [add, setAdd] = useState(false), [list, again] = useData(() => api.books(q), [q])
  useEvent(e => { if (e.kind === 'books') again() })
  if (!list) return null
  const read = list.filter(b => b.state === 'read'), shelves = [...new Set(read.map(b => b.shelf))].sort(), row = (l: typeof list) => <ul className="covers">{l.map(b => <li key={b.id}><button onClick={() => go('book/' + b.id)}><Cover b={b} /><b>{b.title}</b><small>{b.author}</small>{b.learned > 0 && <small>{plural(b.learned, 'note')}</small>}</button></li>)}</ul>
  return (
    <Page title="Books" side={<button className="primary" onClick={() => setAdd(true)}><Plus size={15} />Add a book</button>}>
      {!list.length && !q ? <p className="lead">Add educational books you have read or want to read. Professor sorts each one by subject, and you can write down what you learned from it.</p> : <input type="search" aria-label="Search books" placeholder="Search titles, authors, topics and what you learned" value={q} onChange={e => setQ(e.target.value)} />}
      {!!q && !list.length && <p className="quiet">No book matches.</p>}
      {LISTS.filter(([s]) => s !== 'read' && list.some(b => b.state === s)).sort(([a]) => a === 'reading' ? -1 : 1).map(([s, name]) => <section key={s} className="shelf"><h2>{name}</h2>{row(list.filter(b => b.state === s))}</section>)}
      {!!read.length && <div className="shelves">{shelves.map(s => <section key={s} className="shelf"><h2>{s}</h2>{row(read.filter(b => b.shelf === s))}</section>)}</div>}
      {!q && <Next only="books" of="books" title="Books worth buying next" button="Suggest books" />}
      {add && <AddBook onClose={() => setAdd(false)} />}
    </Page>
  )
}

function Write({ start, label, onSave, onCancel, keep }: { start: Pick<Learned, 'html' | 'spot'>; label: string; onSave: (html: string, spot: string) => Promise<unknown>; onCancel?: () => void; keep?: string }) {
  const [d, setD] = useState(() => { try { return keep && JSON.parse(localStorage.getItem(keep) ?? '') || start } catch { return start } }), busy = useRef(false)
  useEffect(() => { if (keep) { if (d.html || d.spot) localStorage.setItem(keep, JSON.stringify(d)); else localStorage.removeItem(keep) } }, [d, keep])
  const save = async () => { if (busy.current || !d.html) return; busy.current = true; const ok = await onSave(d.html, d.spot); busy.current = false; if (ok && keep) setD({ html: '', spot: '' }) }
  return (
    <form className="learn" onSubmit={e => { e.preventDefault(); save() }} onKeyDown={e => { if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); save() } }}>
      <RichText blocks html={d.html} label="What you learned" placeholder="Write something you learned" autoFocus={!!onCancel} onChange={html => setD((x: typeof d) => ({ ...x, html }))} />
      <div className="row"><input aria-label="Page or chapter" placeholder="Page or chapter (optional)" value={d.spot} onChange={e => setD({ ...d, spot: e.target.value })} /><span className="grow" />{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}<button className="primary" disabled={!d.html}>{label}</button></div>
    </form>
  )
}

export function BookPage({ id }: { id: number }) {
  const [b, again, error] = useData(() => api.book(id), [id]), [ai] = useData(() => native.ai(), []), [edit, setEdit] = useState(false), [open, setOpen] = useState(0)
  useEvent(e => { if (e.kind === 'books') again() })
  if (error) return <Page title="Book"><p className="quiet">{error}</p></Page>
  if (!b) return null
  const save = (html: string, spot: string, note?: number) => attempt(() => api.learn({ id: note, bookId: id, html, spot }))
  const erase = (n: Learned) => attempt(async () => { await api.unlearn(n.id, true); toast('Note deleted', { label: 'Undo', run: () => attempt(() => api.unlearn(n.id, false)) }) })
  const remove = () => attempt(async () => { await api.dropBook(id, true); go('books'); toast(`Removed ${b.title}`, { label: 'Undo', run: () => attempt(async () => { await api.dropBook(id, false); go('book/' + id) }) }) })
  return (
    <div className="page book">
      <div className="spine"><Cover b={b} /><label className="field">List<select value={b.state} onChange={e => attempt(() => api.shelveBook(id, e.target.value as Shelved))}>{LISTS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>{b.state === 'read' && <label className="field">Finished on<input type="date" value={b.finished} onChange={e => attempt(() => api.finishBook(id, e.target.value))} /></label>}</div>
      <div className="leaf">
        <div className="top"><h1>{b.title}</h1><div className="row"><button onClick={() => setEdit(true)}>Edit</button><button className="danger" onClick={remove}>Remove</button></div></div>
        <p className="tags">{[b.author, b.year ? String(b.year) : '', b.pages ? `${b.pages} pages` : '', b.raters ? stars(b.rating, b.raters) : ''].filter(Boolean).map(t => <span key={t}>{t}</span>)}</p>
        <div className="chips"><button className="on" onClick={() => go('books/' + encodeURIComponent(b.shelf))}>{b.shelf}</button>{b.topics.map(t => <button key={t} onClick={() => go('books/' + encodeURIComponent(t))}>{t}</button>)}</div>
        {b.about && <p>{b.about}</p>}
        {b.busy ? <p className="row quiet" role="status"><LoaderCircle className="spin" size={15} />Cataloging this book</p> : <>
          {b.error && <p className="quiet">The AI could not catalog this book. {b.error}</p>}
          {(b.by === 'library' || b.by === '' || !!b.error) && ai?.ready && b.state !== 'want' && <p><button className="link" onClick={() => attempt(() => api.sortBook(id))}>Catalog it with AI</button></p>}</>}
        {!!b.links.length && <section><h2>Connected to</h2><ul className="sources">{b.links.map(l => <li key={l.kind + l.id}><button className="link" onClick={() => go(`${l.kind}/${l.id}`)}>{l.title}</button><small>{[l.kind === 'course' ? 'Course' : 'Book', l.why].filter(Boolean).join('. ')}</small></li>)}</ul></section>}
        <section className="notes"><h2>What I learned</h2>
          <Write keep={`learned-${id}`} start={{ html: '', spot: '' }} label="Add" onSave={save} />
          {b.notes.map(n => open === n.id ? <Write key={n.id} start={n} label="Save" onCancel={() => setOpen(0)} onSave={async (h, s) => { const ok = await save(h, s, n.id); if (ok) setOpen(0); return ok }} />
            : <article key={n.id}><header><small className="grow">{[n.spot, new Date(n.made).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join(' · ')}</small><button className="icon" aria-label="Edit note" title="Edit note" onClick={() => setOpen(n.id)}><Pencil size={15} /></button><button className="icon" aria-label="Delete note" title="Delete note" onClick={() => erase(n)}><Trash2 size={15} /></button></header><Html html={n.html} /></article>)}</section>
      </div>
      {edit && <Details title="Edit book" book={b} label="Save" onClose={() => setEdit(false)} onSave={x => attempt(async () => { await api.editBook(id, x); setEdit(false) })} />}
    </div>
  )
}
