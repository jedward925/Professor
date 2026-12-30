import { useEffect, useRef, useState } from 'react'
import { BookMarked, Compass, GraduationCap, Layers, LayoutDashboard, Lightbulb, NotebookPen, Play, Search, Settings as Gear, Sparkles, StickyNote, type LucideIcon } from 'lucide-react'
import type { Hit } from '../core/types.ts'
import { api, go, useData } from './api.ts'

const KIND: Record<Hit['kind'], [string, LucideIcon]> = { course: ['Course', GraduationCap], lesson: ['Lesson', Play], page: ['Notebook', NotebookPen], note: ['Rough note', StickyNote], book: ['Book', BookMarked], learned: ['Book note', StickyNote], card: ['Card', Layers], thought: ['Quick thought', Lightbulb], wish: ['Want to learn', Sparkles] }
const PLACES: { title: string; to: string; icon: LucideIcon }[] = [{ title: 'Dashboard', to: 'today', icon: LayoutDashboard }, { title: 'Courses', to: 'courses', icon: GraduationCap }, { title: 'Review cards', to: 'review', icon: Layers }, { title: 'Books', to: 'books', icon: BookMarked }, { title: 'Notebook', to: 'notes', icon: NotebookPen }, { title: 'Progress', to: 'progress', icon: Compass }, { title: 'Find a course', to: 'find', icon: Search }, { title: 'Settings', to: 'settings', icon: Gear }]

export function Seek({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(''), [on, setOn] = useState(0), [hits] = useData(() => api.seek(q), [q]), [last] = useData(() => api.resume(), []), ref = useRef<HTMLDialogElement>(null), list = useRef<HTMLDivElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  useEffect(() => setOn(0), [q])
  const t = q.trim().toLowerCase(), rows = [...!t && last ? [{ title: `Continue ${last.title}`, sub: last.course, to: `study/${last.itemId}/${last.part}`, icon: Play as LucideIcon }] : [], ...(t ? hits ?? [] : []).map(h => ({ title: h.title, sub: [KIND[h.kind][0], h.sub].filter(Boolean).join(' · '), to: h.to, icon: KIND[h.kind][1] })), ...PLACES.filter(p => !t || p.title.toLowerCase().includes(t)).map(p => ({ ...p, sub: '' })), ...t ? [{ title: `Find a course on “${q.trim()}”`, sub: '', to: 'find/' + encodeURIComponent(q.trim()), icon: Search as LucideIcon }] : []]
  const open = (i: number) => { const r = rows[i]; if (r) { onClose(); go(r.to) } }
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [on])
  return (
    <dialog ref={ref} className="seek" aria-label="Search everything" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="seekbar"><Search size={18} aria-hidden /><input autoFocus role="combobox" aria-expanded aria-controls="seek-list" aria-activedescendant={`seek-${on}`} aria-label="Search everything" placeholder="Search lessons, notes, books and cards" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOn(i => (i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length) } else if (e.key === 'Enter') { e.preventDefault(); open(on) } }} /></div>
      <div id="seek-list" ref={list} role="listbox" aria-label="Results">{rows.map((r, i) => <button key={r.to + i} id={`seek-${i}`} type="button" role="option" tabIndex={-1} aria-selected={i === on} onMouseMove={() => { if (on !== i) setOn(i) }} onClick={() => open(i)}><r.icon size={17} strokeWidth={1.7} /><span><b className="clip">{r.title}</b>{r.sub && <small className="clip">{r.sub}</small>}</span></button>)}</div>
    </dialog>
  )
}
