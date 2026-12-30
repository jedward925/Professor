import { useEffect, useMemo, useRef, useState } from 'react'
import { DOMParser as PmParser } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/react'
import { ArrowLeft, Check as Tick, ChevronLeft, ChevronRight, CornerDownRight, GripVertical, LoaderCircle, SearchCheck } from 'lucide-react'
import type { Sheet } from '../core/types.ts'
import { api, attempt, go, native, useData, useEvent, useSaver } from './api.ts'
import { RichText, PIECE } from './editor.tsx'
import { clean, esc, Html } from './html.tsx'
import { Dialog, KindIcon } from './ui.tsx'

interface Piece { html: string; text: string }
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
const words = (html: string) => { const d = new DOMParser().parseFromString(html, 'text/html').body; for (const e of d.querySelectorAll('[data-latex]')) e.textContent = e.getAttribute('data-latex'); return d.textContent ?? '' }
export function pieces(html: string, href: string, name: string): Piece[] {
  const body = new DOMParser().parseFromString(clean(html), 'text/html').body, out: Piece[] = [], from = `<a href="${esc(href)}">(${esc(name)})</a>`
  const add = (el: Element) => {
    const text = words(el.outerHTML)
    if (!text.trim() && !el.querySelector('img, [data-latex]') && !el.matches('img, [data-latex]')) return
    const c = el.cloneNode(true) as Element, own = [...c.querySelectorAll('a')].some(a => a.getAttribute('href')?.startsWith('#/study/')), last = c.matches('p') ? c : [...c.querySelectorAll('p')].at(-1)
    if (!own && last && !c.matches('table')) last.insertAdjacentHTML('beforeend', ' ' + from)
    out.push({ html: c.outerHTML + (own || last && !c.matches('table') ? '' : `<p>${from}</p>`), text: norm(text) })
  }
  for (const el of body.children) {
    if (!el.matches('ul, ol')) { add(el); continue }
    for (const li of el.children) { const l = el.cloneNode(false) as Element; l.removeAttribute('start'); l.append(li.cloneNode(true)); add(l) }
  }
  return out
}
export function append(ed: Editor, html: string) {
  const el = document.createElement('div')
  el.innerHTML = clean(html)
  const add = PmParser.fromSchema(ed.schema).parse(el), { doc, tr } = ed.state, last = doc.lastChild, end = doc.content.size, first = add.firstChild
  const blank = last?.type.name === 'paragraph' && !last.content.size, prev = blank ? doc.maybeChild(doc.childCount - 2) : last
  if (prev && first && add.childCount === 1 && prev.type === first.type && /List$/.test(prev.type.name)) tr.insert(end - (blank ? last!.nodeSize : 0) - 1, first.content)
  else if (last && blank) tr.replaceWith(end - last.nodeSize, end, add.content)
  else tr.insert(end, add.content)
  ed.view.dispatch(tr)
  ed.view.dom.lastElementChild?.scrollIntoView({ block: 'nearest' })
}

function Pieces({ list, page, onAdd }: { list: Piece[]; page: string; onAdd: (html: string) => void }) {
  return <ul className="pieces-list">{list.map((x, i) => { const used = !!x.text && page.includes(x.text); return (
    <li key={i} className={used ? 'used' : ''} draggable onDragStart={e => { e.dataTransfer.setData('text/html', x.html); e.dataTransfer.setData(PIECE, '1'); e.dataTransfer.effectAllowed = 'copy' }}>
      <GripVertical size={14} aria-hidden /><Html html={x.html} /><button className="icon" aria-label={used ? 'Add this again' : 'Add this to my page'} title={used ? 'Already on your page. Add it again' : 'Add this to my page'} onClick={() => onAdd(x.html)}>{used ? <Tick size={15} /> : <CornerDownRight size={15} />}</button></li>) })}</ul>
}

export function SheetPage({ course, week }: { course: number; week: number }) {
  const [s, again, error] = useData(() => api.sheet(course, week), [course, week]), [set] = useData(() => api.settings(), [])
  useEvent(e => { if (e.kind === 'pages') again() })
  if (error) return <div className="page"><p className="quiet">{error}</p><p><button onClick={() => go('notes')}>Go to Notebook</button></p></div>
  if (!s || !set) return null
  return <Open s={s} recall={set.recall} again={again} />
}

function Open({ s, recall, again }: { s: Sheet; recall: boolean; again: () => void }) {
  const [start] = useState(s.html), [html, setHtml] = useState(s.html), ed = useRef<Editor | null>(null), [ask, setAsk] = useState(false), [on] = useData(() => native.connected(), [])
  const page = useSaver(start, v => api.savePage(s.courseId, s.week, v), [s.courseId, s.week]), text = useMemo(() => norm(words(html)), [html])
  const any = s.rough.length > 0 || s.quotes.length > 0, sealed = recall && !s.opened && any
  const rough = useMemo(() => s.rough.map(r => ({ ...r, list: pieces(r.html, `#/study/${r.itemId}`, r.title) })), [s.rough]), memory = useMemo(() => pieces(s.memory, '', '').map(p => ({ ...p, html: p.html.replace(/\s?<a href="">\(\)<\/a>|<p><a href="">\(\)<\/a><\/p>/g, '') })), [s.memory])
  const quotes = s.quotes.map(q => ({ html: `<blockquote><p>${esc(q.quote)} <a href="#/study/${q.itemId}/${q.part}/p${q.page}">(${esc(q.title)}, page ${q.page})</a></p></blockquote>`, text: norm(q.quote) }))
  const add = (h: string) => { if (ed.current) append(ed.current, h) }, at = s.weeks.findIndex(w => w.n === s.week), to = (n: number) => go(`notebook/${s.courseId}/${n}`)
  const check = async () => { setAsk(false); localStorage.setItem('check-seen', '1'); if (await page.flush()) await attempt(() => api.checkPage(s.courseId, s.week)) }
  const c = s.check
  return (
    <div className="sheetdesk">
      <header><button className="icon" aria-label="Back to Notebook" title="Back to Notebook" onClick={() => go('notes')}><ArrowLeft size={17} /></button><div className="grow"><h1 className="clip">{s.course}</h1></div>
        {s.busy ? <span className="row quiet" role="status"><LoaderCircle size={15} className="spin" />Checking your page<button onClick={() => api.stopCheck(s.courseId, s.week)}>Stop</button></span> : <button disabled={!on || !text || !s.rough.length} title={!on ? 'Connect an AI in Settings first' : !s.rough.length ? 'There are no rough notes this week to check against' : 'See what your page misses or gets wrong'} onClick={() => localStorage.getItem('check-seen') ? check() : setAsk(true)}><SearchCheck size={16} />Check my page</button>}
        <button className="icon" aria-label="Previous week" title="Previous week" disabled={at <= 0} onClick={() => to(s.weeks[at - 1].n)}><ChevronLeft size={18} /></button><button className="icon" aria-label="Next week" title="Next week" disabled={at >= s.weeks.length - 1} onClick={() => to(s.weeks[at + 1].n)}><ChevronRight size={18} /></button></header>
      <aside aria-label="Rough notes">
        {sealed ? <Recall s={s} again={again} /> : <>
          {s.error && <p className="aim">The page could not be checked. {s.error}</p>}
          {c && <section className="checked"><h2>What to look at again</h2>
            {!c.missed.length && !c.wrong.length && <p>Nothing important is missing, and nothing looks wrong.</p>}
            {!!c.wrong.length && <><h3>Looks wrong</h3><ul>{c.wrong.map((x, i) => <li key={x.quote + i}><div>{x.quote && <q>{x.quote}</q>}<p>{x.why}</p>{x.lesson > 0 && <button className="link" onClick={() => go('study/' + x.lesson)}>{x.title}</button>}</div><input type="checkbox" checked={false} aria-label={`Settled: ${x.why}`} title="Settled" onChange={() => attempt(() => api.settleCheck(s.courseId, s.week, 'wrong', i))} /></li>)}</ul></>}
            {!!c.missed.length && <><h3>Not on your page</h3><ul>{c.missed.map((x, i) => <li key={x.what + i}><div><p>{x.what}</p>{x.lesson > 0 && <button className="link" onClick={() => go('study/' + x.lesson)}>{x.title}</button>}</div><input type="checkbox" checked={false} aria-label={`Settled: ${x.what}`} title="Settled" onChange={() => attempt(() => api.settleCheck(s.courseId, s.week, 'missed', i))} /></li>)}</ul></>}
            <small>AI can be wrong, so go by your lessons.</small></section>}
          {!!memory.length && <section><h2>From memory</h2><Pieces list={memory} page={text} onAdd={add} /></section>}
          {rough.map(r => <section key={r.itemId}><div className="top"><h2 className="row"><KindIcon kind={r.kind} /><button className="link" onClick={() => go('study/' + r.itemId)}>{r.title}</button></h2>{r.list.length > 1 && <button className="link" onClick={() => r.list.forEach(x => add(x.html))}>Add all</button>}</div><Pieces list={r.list} page={text} onAdd={add} /></section>)}
          {!!quotes.length && <section><h2>Highlights</h2><Pieces list={quotes} page={text} onAdd={add} /></section>}
          {!any && <p className="quiet">Notes and highlights you make beside this week’s lectures and readings show up here, ready to bring into your page.</p>}</>}
      </aside>
      <div className="sheet-page"><div className="sheet-in"><p className="quiet">Week {s.week}</p><h2 className="title">{s.title}</h2>{s.aim && <p className="aim">{s.aim}</p>}
        <RichText blocks html={start} label="Notebook page" placeholder="Write this week up in your own words, or drag in pieces from your rough notes" onReady={e => { ed.current = e }} onChange={h => { setHtml(h); page.set(h) }} /></div></div>
      {ask && <Dialog title="Check my page" onClose={() => setAsk(false)} footer={<><button onClick={() => setAsk(false)}>Cancel</button><button className="primary" onClick={check}>Check my page</button></>}><p>Professor sends this week’s rough notes and your page to the AI you chose in Settings. It lists what you left out or got wrong and does not rewrite anything. Pictures are not sent.</p><p>With Claude, this usually costs about 5 to 10 cents and counts toward your monthly limit. Your notes are sent only when you press this button.</p></Dialog>}
    </div>
  )
}

function Recall({ s, again }: { s: Sheet; again: () => void }) {
  const [start] = useState(s.memory), box = useSaver(start, v => api.remember(s.courseId, s.week, v), [s.courseId, s.week]), [some, setSome] = useState(!!start)
  const open = async () => { if (await box.flush()) await attempt(async () => { await api.unseal(s.courseId, s.week); again() }) }
  return (
    <div className="recall"><h2>What do you remember from this week?</h2><p>Write down everything you can before you look at your rough notes. Pulling it from memory helps it stay, and shows you what to go back to.</p>
      <RichText blocks html={start} label="From memory" placeholder="Write what you remember" onChange={h => { setSome(!!h); box.set(h) }} />
      <div className="row"><button className={some ? 'primary' : ''} onClick={open}>{some ? 'Open my rough notes' : 'Skip and open my rough notes'}</button></div></div>
  )
}
