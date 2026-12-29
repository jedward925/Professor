import { useMemo } from 'react'
import DOMPurify from 'dompurify'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { renderCloze } from '../core/cloze.ts'
import type { FactRow } from '../core/types.ts'

export const clean = (html: string) => DOMPurify.sanitize(html, { FORBID_ATTR: ['style', 'id', 'name', 'src'], FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'svg', 'math', 'img', 'video', 'audio'], ALLOWED_URI_REGEXP: /^(?:https?:|#\/)/i })
export const formula = (latex: string, displayMode = false) => katex.renderToString(latex, { displayMode, throwOnError: false, errorColor: 'var(--bad)' })
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const para = (s: string) => s.trim().split(/\n+/).map(l => `<p>${esc(l)}</p>`).join('')
const draw = (html: string) => {
  const d = new DOMParser().parseFromString(clean(html), 'text/html')
  for (const e of d.querySelectorAll('[data-latex]')) e.innerHTML = formula(e.getAttribute('data-latex')!, e.getAttribute('data-type') === 'block-math')
  return d.body.innerHTML
}
export function Html({ html, className = '', onLink }: { html: string; className?: string; onLink?: (href: string) => void }) {
  const out = useMemo(() => draw(html), [html])
  return <div className={'html ' + className} dangerouslySetInnerHTML={{ __html: out }} onClick={e => { const h = (e.target as HTMLElement).closest('a')?.getAttribute('href'); if (!h) return; if (onLink && h.startsWith('#/')) { e.preventDefault(); onLink(h) } else if (!h.startsWith('#/')) { e.preventDefault(); window.open(h) } }} />
}
export function Face({ fact, ord, answer }: { fact: Pick<FactRow, 'kind' | 'front' | 'back'>; ord: number; answer: boolean }) {
  const front = useMemo(() => fact.kind === 'fill' ? renderCloze(fact.front, ord, answer) : fact.front, [fact, ord, answer])
  return <div className="face"><Html html={front} />{answer && fact.back && <><hr /><Html html={fact.back} /></>}</div>
}
