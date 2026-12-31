import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Clock, KeyRound, Layers, NotebookPen, PanelRightClose, PanelRightOpen, Plus, RotateCw } from 'lucide-react'
import type { Lesson, Material, Opened, WorkFile } from '../core/types.ts'
import type { Web } from '../electron/page.ts'
import { api, attempt, go, native, pane, pending, toast, useData, useEvent } from './api.ts'
import { CardForm, type Draft } from './cards.tsx'
import { RichText } from './editor.tsx'
import { esc, Html, para } from './html.tsx'
import { PdfView } from './pdf.tsx'
import { Cover, PaperView, Timer, Unwritten, WorkPanel } from './work.tsx'
import { KindIcon, Seg } from './ui.tsx'

const clock = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(Math.floor(s) % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }
type Side = '' | 'work' | 'notes' | 'cards'
type Tab = { name: string; key?: boolean; m?: Material; paper?: 'questions' | 'answers'; file?: WorkFile; photos?: WorkFile[] }
interface At { part: number; where: string; n: number }
type Send = (text: string, where: string, label: string, to: 'card' | 'note') => void

export function StudyPage({ id, part, where }: { id: number; part: number; where: string }) {
  const [l, again, error] = useData(() => api.lesson(id), [id])
  const [at, setAt] = useState<At>({ part, where, n: 0 }), [side, setSide] = useState<Side>(''), [film, setFilm] = useState(false), [draft, setDraft] = useState<Draft | null>(null), [width, setWidth] = useState(() => +(localStorage.getItem('side') ?? 380))
  const editor = useRef<Editor | null>(null), waiting = useRef(''), [wide, setWide] = useState(() => localStorage.getItem('wide') === '1')
  useEffect(() => { const f = () => setWide(w => { localStorage.setItem('wide', w ? '' : '1'); return !w }); addEventListener('professor-panel', f); return () => removeEventListener('professor-panel', f) }, [])
  useEffect(() => { if (l) api.visit(id, at.part).catch(() => {}) }, [id, at.part, !!l])
  useEffect(() => { setAt(a => ({ part, where, n: a.n + 1 })) }, [part, where])
  useLayoutEffect(() => { document.documentElement.style.setProperty('--side', width + 'px'); localStorage.setItem('side', String(width)) }, [width])
  useEvent(e => { if (e.kind === 'work' && e.item === id) again() })
  const tabs = useMemo((): Tab[] => {
    if (!l) return []
    const mine = l.work?.files ?? [], photos = mine.filter(f => f.type === 'photo')
    return [...l.paper ? [{ name: l.item.title, paper: 'questions' as const }] : l.parts.map(m => ({ name: m.title, m })), ...l.keys.map((m, i) => ({ name: `Official answers${l.keys.length > 1 ? ' ' + (i + 1) : ''}`, m, key: true })), ...l.paper && l.item.done ? [{ name: 'Answers', key: true, paper: 'answers' as const }] : [],
      ...photos.length ? [{ name: photos.length > 1 ? 'Your photos' : 'Your photo', photos }] : [], ...mine.filter(f => f.type === 'pdf').map(file => ({ name: file.name, file }))]
  }, [l])
  const now = tabs[Math.min(at.part, tabs.length - 1)], index = Math.max(0, Math.min(at.part, tabs.length - 1))
  const link = useCallback((h: string) => { const [, page, a, b, c] = h.split('/'); if (page === 'study' && +a === id) setAt(x => ({ part: +b || 0, where: c ?? '', n: x.n + 1 })); else location.hash = h }, [id])
  const write = (html: string) => { const e = editor.current; if (e) e.chain().focus('end').insertContent(html).run(); else waiting.current += html }
  const reveal = () => { if (wide) dispatchEvent(new Event('professor-panel')) }
  const send: Send = (text, spot, label, to) => {
    reveal()
    if (to === 'card') { setDraft({ kind: 'fill', front: text ? para(text) : '', back: '', quote: label, spot: `${index}/${spot}`, courseId: l!.courseId, itemId: id }); setSide('cards') }
    else { setSide('notes'); write(`<blockquote>${para(text)}<p><a href="#/study/${id}/${index}/${spot}">${esc(label)}</a></p></blockquote><p></p>`) }
  }
  if (error) return <div className="page"><p className="quiet">{error}</p><p><button onClick={() => go('today')}>Go to Dashboard</button></p></div>
  if (!l) return null
  const does = !['watch', 'read'].includes(l.item.kind), open = !l.item.done && l.work?.state !== 'in' && l.work?.state !== 'graded', locked = l.item.kind === 'exam' && open && !l.work?.began && !(l.item.made && !l.paper), sitting = l.item.kind === 'exam' && open && !!l.work?.began
  const show: Side = sitting || locked ? 'work' : side || (does ? 'work' : 'notes')
  const see = (f: WorkFile) => { const i = tabs.findIndex(t => t.file?.file === f.file || t.photos?.includes(f)); if (i >= 0) setAt(a => ({ part: i, where: f.type === 'photo' ? f.file : '', n: a.n + 1 })) }
  const done = async () => { const on = !l.item.done; if (await attempt(async () => { await api.check(id, on); return true })) { again(); if (on) toast(l.held ? `Done. The ${l.paper ? '' : 'official '}answers are open now.` : 'Done', l.after ? { label: 'Next', run: () => go('study/' + l.after) } : undefined) } }
  const drag = (e: React.PointerEvent) => { const el = e.currentTarget; el.setPointerCapture(e.pointerId); const move = (m: PointerEvent) => setWidth(Math.max(300, Math.min(innerWidth - 420, innerWidth - m.clientX))); el.addEventListener('pointermove', move as never); el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move as never), { once: true }) }
  return (
    <div className={wide ? 'desk wide' : 'desk'}>
      <header><button className="icon" aria-label={`Back to ${l.course}`} title={`Back to ${l.course}`} onClick={() => go('course/' + l.courseId)}><ArrowLeft size={17} /></button><KindIcon kind={l.item.kind} /><div className="grow"><h1 className="clip">{l.item.title}</h1><small className="clip">{l.course}, week {l.item.week}{l.item.extra && ', supplement'}</small></div>
        {sitting && l.work!.minutes > 0 && <Timer began={l.work!.began} minutes={l.work!.minutes} />}
        {!sitting && !locked && (l.work?.state === 'in' || l.work?.state === 'graded' ? <span className="done row"><Check size={16} />Turned in</span> : <button className={l.item.done ? 'done' : does ? '' : 'primary'} aria-pressed={!!l.item.done} onClick={done}><Check size={15} />{l.item.done ? 'Done' : 'Mark as done'}</button>)}
        <button className="icon" aria-label="Previous lesson" title="Previous lesson" disabled={!l.before} onClick={() => go('study/' + l.before)}><ChevronLeft size={18} /></button><button className="icon" aria-label="Next lesson" title="Next lesson" disabled={!l.after} onClick={() => go('study/' + l.after)}><ChevronRight size={18} /></button><button className="icon" aria-pressed={wide} aria-label={wide ? 'Show the side panel' : 'Hide the side panel'} title={(wide ? 'Show the side panel' : 'Hide the side panel') + ' (⌘\\)'} onClick={() => dispatchEvent(new Event('professor-panel'))}>{wide ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}</button></header>
      <div className="left">
        {tabs.length > 1 && !locked && <div className="tabs" role="tablist" aria-label="Parts of this lesson">{tabs.map((t, i) => <button key={i} role="tab" aria-selected={i === index} title={t.name} onClick={() => setAt(a => ({ part: i, where: '', n: a.n + 1 }))}>{t.key && <KeyRound size={13} />}<span className="clip">{t.name}</span></button>)}</div>}
        {locked ? <Cover key={id} l={l} /> : l.item.made && !l.paper ? <Unwritten l={l} /> : !now ? <p className="blank">This lesson has nothing to open.</p>
          : now.m ? <Viewer key={now.m.url} m={now.m} at={at} onFilm={setFilm} onSend={send} /> : now.paper ? <PaperView l={l} answers={now.paper === 'answers'} />
          : now.file ? <PdfView key={now.file.file} file={'/work/' + now.file.file} url={'work:' + now.file.file} title={now.file.name} jump={null} actions={null} onSend={(t, p, to) => send(t, 'p' + p, `${now.file!.name}, page ${p}`, to)} /> : <Photos list={now.photos!} at={at} />}
      </div>
      <div className="divider" role="separator" aria-orientation="vertical" aria-label="Resize the side panel" aria-valuenow={width} tabIndex={0} onPointerDown={drag} onKeyDown={e => { const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0; if (d) setWidth(w => Math.max(300, Math.min(innerWidth - 420, w + d))) }} />
      <aside className="side" aria-label="Notes and cards">
        {l.aim && <p className="aim"><b>This week</b> {l.aim}</p>}
        {(l.held > 0 || l.inside && !l.item.done) && !locked && <p className="aim key"><KeyRound size={13} />{l.held ? `The ${l.paper ? '' : 'official '}answers open when you turn this in${sitting ? '' : ' or mark it as done'}.` : 'The answers are in the same file, so stop before you reach them.'}</p>}
        {!sitting && !locked && <div className="row"><Seg label="Side panel" value={show} onChange={setSide} options={[...does ? [['work', 'Work'] as [Side, string]] : [], ['notes', 'Rough notes'], ['cards', 'Cards']]} /><span className="grow" /><button className="icon" aria-label="Open this week’s notebook page" title="Open this week’s notebook page" onClick={() => go(`notebook/${l.courseId}/${l.item.week}`)}><NotebookPen size={17} /></button></div>}
        {does && !locked && <div className="fill" hidden={show !== 'work'}><WorkPanel key={id} l={l} onShow={see} onCard={d => { setDraft(d); setSide('cards') }} again={again} /></div>}
        <div className="fill" hidden={show !== 'notes'}><Notes key={id} l={l} index={index} film={film} onCard={t => send(t, '', l.item.title, 'card')} onReady={e => { editor.current = e; if (waiting.current) { write(waiting.current); waiting.current = '' } }} onLink={link} /></div>
        {show === 'cards' && <Cards l={l} index={index} film={film} draft={draft} setDraft={setDraft} />}
      </aside>
    </div>
  )
}

function Photos({ list, at }: { list: WorkFile[]; at: At }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (at.where) box.current?.querySelector(`[data-file="${CSS.escape(at.where)}"]`)?.scrollIntoView({ block: 'start' }) }, [at])
  return <section className="viewer" aria-label="Your photos"><div className="viewbar"><span className="grow clip">{list.length > 1 ? 'Your photos' : 'Your photo'}</span></div><div className="pages photos" ref={box}>{list.map(f => <img key={f.file} data-file={f.file} src={'/work/' + f.file} alt={f.name} />)}</div></section>
}
function Viewer({ m, at, onFilm, onSend }: { m: Material; at: At; onFilm: (on: boolean) => void; onSend: Send }) {
  const [found, , error] = useData(() => api.open(m.url), [m.url]), [whole, setWhole] = useState(false), o: Opened | undefined = whole && found ? { kind: 'page', url: m.url } : found, [extra, setExtra] = useState<Opened | null>(null), tried = useRef('')
  useEffect(() => { setExtra(null); if (at.where) setWhole(false) }, [at])
  useEvent(async e => {
    if (e.kind !== 'pdf') return
    if (tried.current === e.url || o?.kind === 'pdf') return
    tried.current = e.url
    const x = await attempt(() => api.open(e.url))
    if (x?.kind === 'pdf') { setExtra(x); tried.current = '' } else toast('That file could not be shown here.', { label: 'Open in browser', run: () => native.visit(e.url) })
  })
  const out = (url: string) => <button className="icon" aria-label="Open in browser" title="Open in browser" onClick={() => native.visit(url)}><ArrowUpRight size={16} /></button>
  if (error) return <p className="blank">{error}</p>
  if (!o) return <p className="blank quiet">Opening…</p>
  const page = /^p\d+$/.test(at.where) ? { page: +at.where.slice(1) } : null
  if (o.kind === 'pdf') return <Pdf key={o.file} o={o} title={m.title} page={page} n={at.n} actions={out(o.url)} onSend={onSend} />
  const swap = found?.kind === 'video' && !/youtu/.test(new URL(m.url).hostname) && <button onClick={() => setWhole(!whole)}>{whole ? 'Video only' : 'Lecture page'}</button>
  return <><WebView key={o.kind} o={o} m={m} at={at} covered={!!extra} onFilm={onFilm} actions={<>{swap}{out(m.url)}</>} onSend={onSend} />{extra?.kind === 'pdf' && <Pdf key={extra.file} o={extra} title={decodeURIComponent(extra.url.split('/').pop() ?? 'File')} page={null} n={0} lead={<button onClick={() => setExtra(null)}><ArrowLeft size={15} />Back to the page</button>} actions={out(extra.url)} onSend={(t, _, label, to) => onSend(t, '', label, to)} />}</>
}
function Pdf({ o, title, page, n, lead, actions, onSend }: { lead?: React.ReactNode; o: Extract<Opened, { kind: 'pdf' }>; title: string; page: { page: number } | null; n: number; actions: React.ReactNode; onSend: Send }) {
  const jump = useMemo(() => page, [n])
  return <PdfView file={o.file} url={o.url} title={title} jump={jump} lead={lead} actions={actions} onSend={(t, p, to) => onSend(t, 'p' + p, `${title}, page ${p}`, to)} />
}

function WebView({ o, m, at, covered, onFilm, actions, onSend }: { o: Exclude<Opened, { kind: 'pdf' }>; m: Material; at: At; covered: boolean; onFilm: (on: boolean) => void; actions: React.ReactNode; onSend: Send }) {
  const slot = useRef<HTMLDivElement>(null), [w, setW] = useState<Web | null>(null), first = useRef(true), film = o.kind === 'video'
  const label = async () => { if (!film) return ['', m.title] as const; const t = await pane.time().catch(() => 0); return [String(t), `${m.title}, ${clock(t)}`] as const }
  useEvent(async e => { if (e.kind === 'web') setW(e.web); else if (e.kind === 'quote') { const [spot, name] = await label(); onSend(e.text, spot, name, e.to) } })
  useEffect(() => {
    onFilm(film)
    attempt(async () => { const spot = film ? +at.where || (await api.place(o.url))?.spot || 0 : 0; await pane.load(film ? { kind: 'video', id: o.id, url: o.url, spot } : { kind: 'page', url: o.url }) })
    return () => { onFilm(false); pane.leave().catch(() => {}) }
  }, [o.url])
  useEffect(() => { if (first.current) { first.current = false; return } if (film && at.where) pane.seek(+at.where) }, [at])
  useLayoutEffect(() => {
    const place = () => { const r = slot.current?.getBoundingClientRect(); pane.place(r && r.width > 40 && r.height > 40 && !covered && !document.querySelector('dialog[open]') ? { x: r.x, y: r.y, width: r.width, height: r.height } : null).catch(() => {}) }
    const size = new ResizeObserver(place), look = new MutationObserver(place)
    size.observe(slot.current!); look.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
    place()
    return () => { size.disconnect(); look.disconnect(); pane.place(null).catch(() => {}) }
  }, [covered, w?.failed, o.url])
  const quote = async (to: 'card' | 'note') => { const t = await pane.text(); if (!t) return toast('Select some words on the page first.'); const [spot, name] = await label(); onSend(t, spot, name, to) }
  return (
    <section className="viewer" aria-label={m.title} hidden={covered}>
      <div className="viewbar">{!film && <><button className="icon" aria-label="Back" title="Back" disabled={!w?.back} onClick={() => pane.go('back')}><ArrowLeft size={16} /></button><button className="icon" aria-label="Forward" title="Forward" disabled={!w?.forward} onClick={() => pane.go('forward')}><ArrowRight size={16} /></button></>}
        <button className="icon" aria-label="Reload" title="Reload" onClick={() => pane.go('reload')}><RotateCw size={15} /></button><span className="grow clip">{film ? m.title : w?.loading ? 'Loading…' : w?.host}</span>
        {!film && <><button onClick={() => quote('card')}><Layers size={14} />Make a card</button><button onClick={() => quote('note')}><NotebookPen size={14} />Add to notes</button></>}{actions}</div>
      <div className="slot" ref={slot}>{w?.failed && <div className="blank"><p>{film ? 'The video' : 'This page'} could not be loaded.</p><p className="row"><button onClick={() => pane.go('reload')}>Try again</button><button onClick={() => native.visit(m.url)}>Open in browser</button></p></div>}</div>
    </section>
  )
}

function Notes({ l, index, film, onReady, onLink, onCard }: { onCard: (text: string) => void; l: Lesson; index: number; film: boolean; onReady: (e: Editor) => void; onLink: (h: string) => void }) {
  const [start] = useState(l.note), next = useRef(l.note), saved = useRef(l.note), timer = useRef(0), ed = useRef<Editor | null>(null)
  const flush = useCallback(async () => { clearTimeout(timer.current); const v = next.current; if (v === saved.current) return; const was = saved.current; saved.current = v; if (!await attempt(async () => { await api.saveNote(l.item.id, v); return true })) saved.current = was }, [l.item.id])
  useEffect(() => { pending.add(flush); const f = () => { flush() }; addEventListener('beforeunload', f); addEventListener('blur', f); return () => { pending.delete(flush); removeEventListener('beforeunload', f); removeEventListener('blur', f); flush() } }, [flush])
  const stamp = async () => { const t = await pane.time().catch(() => 0); ed.current?.chain().focus().insertContent([{ type: 'text', text: clock(t), marks: [{ type: 'link', attrs: { href: `#/study/${l.item.id}/${index}/${t}` } }] }, { type: 'text', text: ' ' }]).run() }
  const more = film ? [{ name: 'Time in the video', also: 'moment stamp clock', icon: Clock, run: (c: { run: () => unknown }) => { c.run(); stamp() } }] : []
  return <RichText blocks more={more} onCard={onCard} html={start} label="Notes" placeholder="Write rough notes, or press / for commands" onLink={onLink} onReady={e => { ed.current = e; onReady(e) }} onChange={h => { next.current = h; clearTimeout(timer.current); timer.current = window.setTimeout(flush, 500) }}
    extra={film && <button type="button" className="tool text stamp" title="Add a link to this moment in the video" onMouseDown={e => e.preventDefault()} onClick={stamp}><Clock size={14} />Time</button>} />
}

function Cards({ l, index, film, draft, setDraft }: { l: Lesson; index: number; film: boolean; draft: Draft | null; setDraft: (d: Draft | null) => void }) {
  const [list, again] = useData(() => api.facts({ itemId: l.item.id }), [l.item.id])
  useEvent(e => { if (e.kind === 'cards') again() })
  const fresh = async () => { const t = film ? await pane.time().catch(() => 0) : 0, m = [...l.parts, ...l.keys][index]; setDraft({ kind: 'ask', front: '', back: '', quote: m ? m.title + (film ? `, ${clock(t)}` : '') : l.item.title, spot: `${index}/${film ? t : ''}`, courseId: l.courseId, itemId: l.item.id }) }
  if (draft) return <div className="fill cards"><CardForm key={draft.id ?? draft.front} draft={draft} onDone={() => setDraft(null)} /></div>
  return <div className="fill cards"><button onClick={fresh}><Plus size={15} />New card</button>{list?.length ? <ul>{list.map(f => <li key={f.id}><button onClick={() => setDraft(f)}><Html html={f.front.replace(/\{\{c\d+::|\}\}/g, '')} /><small>{f.due}</small></button></li>)}</ul> : list && <p className="quiet">Cards you make here come back for review on the days you are about to forget them.</p>}</div>
}
