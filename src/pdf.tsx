import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as pdfjs from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { Highlighter, Layers, Minus, NotebookPen, Plus, Trash2 } from 'lucide-react'
import type { Color, Mark, Rect } from '../core/types.ts'
import { unbreak } from '../core/util.ts'
import { api, attempt, toast, useData } from './api.ts'

pdfjs.GlobalWorkerOptions.workerSrc = worker
const COLORS: Color[] = ['yellow', 'green', 'blue', 'pink']
const memory = { color: 'yellow' as Color, zoom: 1 }
interface Part { page: number; rects: Rect[]; text: string }
type Send = (text: string, page: number, to: 'card' | 'note') => void

function partsOf(range: Range, box: HTMLElement): Part[] {
  const around = [...box.querySelectorAll('.textLayer')].map(l => [...l.childNodes].map(n => n.textContent).join('\n')).join('\n')
  return [...box.querySelectorAll<HTMLElement>('[data-page]')].filter(e => range.intersectsNode(e)).flatMap(el => {
    const layer = el.querySelector('.textLayer'), page = el.getBoundingClientRect(), found: DOMRect[] = []
    let text = ''
    if (!layer) return []
    const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!range.intersectsNode(n)) continue
      if (n instanceof HTMLBRElement) { text += '\n'; continue }
      if (!(n instanceof Text)) continue
      const r = document.createRange(); r.selectNodeContents(n)
      if (n === range.startContainer) r.setStart(n, range.startOffset)
      if (n === range.endContainer) r.setEnd(n, range.endOffset)
      text += r.toString()
      if (r.toString().trim()) found.push(r.getBoundingClientRect())
    }
    const rows: { l: number; t: number; r: number; b: number }[] = []
    for (const f of found.filter(f => f.width > 0.5 && f.height > 0.5)) {
      const on = rows.at(-1), high = Math.min(f.height, on ? on.b - on.t : f.height)
      if (on && Math.min(on.b, f.bottom) - Math.max(on.t, f.top) > high * 0.5 && f.left - on.r < high * 1.2 && f.left > on.l - 1) { on.r = Math.max(on.r, f.right); on.t = Math.min(on.t, f.top); on.b = Math.max(on.b, f.bottom) }
      else rows.push({ l: f.left, t: f.top, r: f.right, b: f.bottom })
    }
    text = unbreak(text, around)
    return rows.length && text ? [{ page: +el.dataset.page!, text, rects: rows.map(q => ({ x: (q.l - page.left) / page.width, y: (q.t - page.top) / page.height, w: (q.r - q.l) / page.width, h: (q.b - q.t) / page.height })) }] : []
  })
}

export function PdfView({ file, url, title, jump, lead, actions, onSend }: { lead?: ReactNode; file: string; url: string; title: string; jump: { page: number } | null; actions: ReactNode; onSend: Send }) {
  const box = useRef<HTMLDivElement>(null), post = useRef(0), place = useRef<{ page: number; part: number } | null>(null)
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null), [error, setError] = useState(''), [zoom, setZoom] = useState(memory.zoom), [at, setAt] = useState(1), [width, setWidth] = useState(0)
  const [marks = [], again] = useData(() => api.marks(url), [url])
  const [pick, setPick] = useState<{ x: number; y: number; text: string; page: number; parts: Part[]; mark?: number } | null>(null), picked = pick?.mark ? marks.find(m => m.id === pick.mark) : undefined
  const by = (d: number) => setZoom(z => memory.zoom = Math.max(0.5, Math.min(3, z + d)))
  const keep = () => { clearTimeout(post.current); if (place.current) api.setPlace(url, place.current.part, place.current.page).catch(() => {}) }
  useEffect(() => {
    const task = pdfjs.getDocument({ url: file.startsWith('/') ? file : '/files/' + file, cMapUrl: '/pdf/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdf/standard_fonts/', wasmUrl: '/pdf/wasm/' })
    let live = true
    Promise.all([task.promise, api.place(url)]).then(([d, p]) => { if (!live) return; place.current = jump ? { page: jump.page, part: 0 } : p?.page ? { page: Math.min(p.page, d.numPages), part: p.spot } : { page: 1, part: 0 }; setAt(place.current.page); setDoc(d) }, () => { if (live) setError('This file could not be shown here. Use Open in browser instead.') })
    return () => { live = false; keep(); setDoc(null); task.destroy() }
  }, [file])
  useEffect(() => { const ro = new ResizeObserver(() => setWidth(box.current?.clientWidth ?? 0)); ro.observe(box.current!); return () => ro.disconnect() }, [])
  const wide = Math.min(1000, width - 32) * zoom
  const bring = () => { const b = box.current!, el = place.current && b.querySelector<HTMLElement>(`[data-page="${place.current.page}"]`); if (el && place.current) { const q = el.getBoundingClientRect(); b.scrollTop += q.top + place.current.part * q.height - b.getBoundingClientRect().top - 8 } }
  useLayoutEffect(() => { bring(); setPick(null) }, [wide, doc])
  useEffect(() => { if (jump && doc) { place.current = { page: Math.min(jump.page, doc.numPages), part: 0 }; bring() } }, [jump])
  const scrolled = () => {
    const b = box.current!, top = b.getBoundingClientRect().top + 8, el = [...b.querySelectorAll<HTMLElement>('[data-page]')].find(e => e.getBoundingClientRect().bottom > top)
    if (!el || !doc) return
    const q = el.getBoundingClientRect()
    place.current = { page: +el.dataset.page!, part: Math.max(0, (top - q.top) / q.height) }
    setAt(b.scrollTop > 0 && b.scrollTop + b.clientHeight >= b.scrollHeight - 2 ? doc.numPages : place.current.page)
    clearTimeout(post.current); post.current = window.setTimeout(keep, 800)
  }
  const add = async (l: Omit<Mark, 'id'>[]) => { await attempt(async () => { for (const m of l) await api.addMark(m) }); getSelection()?.removeAllRanges(); setPick(null); again() }
  const drop = (m: Mark) => attempt(async () => { await api.dropMark(m.id); setPick(null); again(); toast('Highlight removed', { label: 'Undo', run: () => add([m]) }) })
  const paint = async (color: Color) => { memory.color = color; if (picked) { await attempt(() => api.dropMark(picked.id)); add([{ ...picked, color }]) } else add(pick!.parts.map(p => ({ url, page: p.page, rects: p.rects, quote: p.text, color }))) }
  const up = (e: React.MouseEvent) => { if ((e.target as HTMLElement).closest('.picks')) return; const { clientX, clientY } = e; setTimeout(() => {
    const s = getSelection(), b = box.current, text = s?.toString().replace(/\s+/g, ' ').trim() ?? '', el = s?.anchorNode?.parentElement?.closest<HTMLElement>('[data-page]')
    if (!b) return
    const a = b.getBoundingClientRect()
    if (!text) {
      const page = [...b.querySelectorAll<HTMLElement>('[data-page]')].find(p => { const q = p.getBoundingClientRect(); return clientX >= q.left && clientX <= q.right && clientY >= q.top && clientY <= q.bottom }), q = page?.getBoundingClientRect()
      const x = q ? (clientX - q.left) / q.width : 0, y = q ? (clientY - q.top) / q.height : 0, m = page && marks.findLast(m => m.page === +page.dataset.page! && m.rects.some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h))
      return setPick(m ? { x: Math.max(8, Math.min(a.width - 380, clientX - a.left - 40)), y: clientY - a.top + b.scrollTop + 14, text: m.quote, page: m.page, parts: [], mark: m.id } : null)
    }
    if (!el || !b.contains(el)) return setPick(null)
    const range = s!.getRangeAt(0), parts = partsOf(range, b), r = range.getBoundingClientRect()
    if (parts.length) setPick({ x: Math.max(8, Math.min(a.width - 380, r.left - a.left)), y: r.bottom - a.top + b.scrollTop + 6, text: parts.map(x => x.text).join(' '), page: parts[0].page, parts })
  }) }
  const send = (to: 'card' | 'note') => { onSend(pick!.text, pick!.page, to); if (!picked && pick!.parts.length) paint(memory.color); else setPick(null) }
  return (
    <section className="viewer" aria-label={title}>
      <div className="viewbar">{lead}<span className="grow clip">{title}</span>{doc && <span className="quiet">{at} of {doc.numPages}</span>}<button className="icon" aria-label="Zoom out" onClick={() => by(-0.15)}><Minus size={15} /></button><button className="icon" aria-label="Zoom in" onClick={() => by(0.15)}><Plus size={15} /></button>{actions}</div>
      <div className="pages" ref={box} tabIndex={-1} onScroll={scrolled} onMouseUp={up}>
        {error && <p className="blank">{error}</p>}
        {doc && width > 0 && Array.from({ length: doc.numPages }, (_, i) => <Sheet key={i} doc={doc} n={i + 1} width={wide} marks={marks.filter(m => m.page === i + 1)} />)}
        {pick && (!pick.mark || picked) && <div className="picks" role="toolbar" aria-label={picked ? 'This highlight' : 'Selected text'} style={{ left: pick.x, top: pick.y }} onMouseDown={e => e.preventDefault()}>
          <span className="swatches" role="group" aria-label="Highlight color"><Highlighter size={14} />{COLORS.map(c => <button key={c} className={c + (c === picked?.color ? ' on' : '')} aria-label={`Highlight in ${c}`} title={`Highlight in ${c}`} onClick={() => paint(c)} />)}</span>
          <button onClick={() => send('card')}><Layers size={14} />Make a card</button><button onClick={() => send('note')}><NotebookPen size={14} />Add to notes</button>
          {picked && <button className="icon" aria-label="Remove highlight" title="Remove highlight" onClick={() => drop(picked)}><Trash2 size={14} /></button>}</div>}
      </div>
    </section>
  )
}

function Sheet({ doc, n, width, marks }: { doc: pdfjs.PDFDocumentProxy; n: number; width: number; marks: Mark[] }) {
  const el = useRef<HTMLDivElement>(null), ink = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(1.294), [near, setNear] = useState(false), [size, setSize] = useState(width)
  useEffect(() => { if (size === width) return; const t = setTimeout(() => setSize(width), 120); return () => clearTimeout(t) }, [width, size])
  useEffect(() => { const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '900px' }); io.observe(el.current!); return () => io.disconnect() }, [])
  useEffect(() => { let live = true; if (n === 1) return; doc.getPage(1).then(p => { const v = p.getViewport({ scale: 1 }); if (live) setRatio(r => r === 1.294 ? v.height / v.width : r) }, () => {}); return () => { live = false } }, [doc])
  useEffect(() => {
    if (!near) return ink.current!.replaceChildren()
    let live = true, render: pdfjs.RenderTask | undefined, layer: pdfjs.TextLayer | undefined
    const host = ink.current!
    ;(async () => {
      const page = await doc.getPage(n), base = page.getViewport({ scale: 1 })
      if (!live) return
      setRatio(base.height / base.width)
      const scale = size / base.width, view = page.getViewport({ scale }), dpr = Math.min(2, devicePixelRatio || 1), canvas = document.createElement('canvas'), text = document.createElement('div')
      canvas.width = Math.floor(view.width * dpr); canvas.height = Math.floor(view.height * dpr)
      text.className = 'textLayer'
      host.style.setProperty('--total-scale-factor', String(scale)); host.style.setProperty('--scale-factor', String(scale))
      render = page.render({ canvas, viewport: page.getViewport({ scale: scale * dpr }) })
      await render.promise
      if (!live) return
      layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: view })
      await layer.render()
      if (live) host.replaceChildren(canvas, text)
    })().catch(e => { if (e?.name !== 'RenderingCancelledException' && e?.name !== 'AbortException' && live) console.error(e) })
    return () => { live = false; render?.cancel(); layer?.cancel() }
  }, [near, size, doc, n])
  return <div className="sheet" data-page={n} ref={el} style={{ width, height: width * ratio }}><div className="ink" ref={ink} /><div className="inks" aria-hidden>{marks.flatMap(m => m.rects.map((r, i) => <i key={m.id + '.' + i} className={m.color} style={{ left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }} />))}</div></div>
}
