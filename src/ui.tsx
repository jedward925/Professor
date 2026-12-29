import { useEffect, useId, useRef, type ReactNode } from 'react'
import { BookOpen, Dumbbell, FileText, Hammer, PencilLine, Play, X, type LucideIcon } from 'lucide-react'
import type { ItemKind } from '../core/types.ts'

export function Dialog({ title, onClose, children, footer, wide }: { wide?: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose() }}>
      <header><h2 id={id}>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
      <div className="dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  )
}
export const Seg = <T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) => (
  <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, n]) => <button type="button" key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{n}</button>)}</div>
)
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`
const KINDS: Record<ItemKind, [LucideIcon, string]> = { watch: [Play, 'Watch'], read: [BookOpen, 'Read'], homework: [PencilLine, 'Homework'], exam: [FileText, 'Exam'], project: [Hammer, 'Project'], practice: [Dumbbell, 'Practice'] }
export const KindIcon = ({ kind }: { kind: ItemKind }) => { const I = KINDS[kind][0]; return <I size={17} strokeWidth={1.75} aria-hidden /> }
export const kindName = (k: ItemKind) => KINDS[k][1]
export const date = (iso: string, long = false) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', long ? { weekday: 'long', month: 'long', day: 'numeric' } : { month: 'short', day: 'numeric' }) }
export const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const nextMonday = () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return isoOf(d) }
export const time = (min: number) => min < 60 ? `${min} min` : `${+(min / 60).toFixed(1)} hr`
export const Out = ({ url, children, className }: { url: string; children: ReactNode; className?: string }) => <a className={className} href={url} target="_blank" rel="noreferrer" title={url}>{children}</a>
export const Page = ({ title, children, side }: { title: string; children: ReactNode; side?: ReactNode }) => <div className="page"><div className="top"><h1>{title}</h1>{side}</div>{children}</div>
