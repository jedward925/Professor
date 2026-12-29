import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import { Bold, EyeOff, Heading, Highlighter, Italic, List, ListOrdered, Quote, Sigma } from 'lucide-react'
import { clean, formula } from './html.tsx'
import { Dialog } from './ui.tsx'

export function hide(ed: Editor) {
  const { from, to, empty } = ed.state.selection
  if (empty) return false
  const used = [...ed.state.doc.textBetween(0, ed.state.doc.content.size, ' ').matchAll(/\{\{c(\d+)::/g)].map(m => +m[1])
  return ed.chain().focus().command(({ tr }) => { tr.insertText('}}', to).insertText(`{{c${Math.max(0, ...used) + 1}::`, from); return true }).run()
}
interface Edit { latex: string; block: boolean; pos: number | null }

export function RichText({ html, onChange, placeholder = '', label, cloze, autoFocus, onReady, onLink, extra }: { html: string; onChange: (html: string) => void; placeholder?: string; label: string; cloze?: boolean; autoFocus?: boolean; onReady?: (e: Editor) => void; onLink?: (href: string) => void; extra?: ReactNode }) {
  const change = useRef(onChange), link = useRef(onLink), last = useRef(html), [math, setMath] = useState<Edit | null>(null)
  change.current = onChange; link.current = onLink
  const ed = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false, autolink: true, isAllowedUri: u => /^(https?:|#\/)/i.test(u) } }), Highlight, Placeholder.configure({ placeholder }),
      InlineMath.configure({ katexOptions: { throwOnError: false }, onClick: (n, pos) => setMath({ latex: n.attrs.latex, block: false, pos }) }), BlockMath.configure({ katexOptions: { throwOnError: false, displayMode: true }, onClick: (n, pos) => setMath({ latex: n.attrs.latex, block: true, pos }) })],
    content: clean(html), autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { 'aria-label': label, role: 'textbox', 'aria-multiline': 'true', class: 'html' },
      handleClick: (_, __, e) => { const h = (e.target as HTMLElement).closest('a')?.getAttribute('href'); if (!h) return false; if (h.startsWith('#/')) { if (link.current) link.current(h); else location.hash = h; return true } if (e.metaKey) { window.open(h); return true } return false },
    },
    onUpdate: ({ editor }) => { const v = editor.isEmpty ? '' : editor.getHTML(); last.current = v; change.current(v) },
  })
  useEffect(() => { if (ed) onReady?.(ed) }, [ed])
  useEffect(() => { if (ed && html !== last.current) { last.current = html; ed.commands.setContent(clean(html), { emitUpdate: false }) } }, [html, ed])
  if (!ed) return null
  const put = (latex: string, block: boolean) => {
    const c = ed.chain().focus(), pos = math!.pos
    if (pos === null) (block ? c.insertBlockMath({ latex }) : c.insertInlineMath({ latex })).run()
    else if (!latex) c.setNodeSelection(pos).deleteSelection().run()
    else if (block !== math!.block) c.setNodeSelection(pos).deleteSelection().insertContent({ type: block ? 'blockMath' : 'inlineMath', attrs: { latex } }).run()
    else (block ? c.updateBlockMath({ latex, pos }) : c.updateInlineMath({ latex, pos })).run()
    setMath(null)
  }
  return (
    <div className="rich" onKeyDown={e => { if (cloze && e.metaKey && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); hide(ed) } }}>
      <Bar ed={ed} cloze={cloze} extra={extra} onMath={() => setMath({ latex: ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to, ' ').trim(), block: false, pos: null })} />
      <EditorContent editor={ed} />
      {math && <Formula start={math} onClose={() => setMath(null)} onPut={put} />}
    </div>
  )
}

function Bar({ ed, cloze, extra, onMath }: { ed: Editor; cloze?: boolean; extra?: ReactNode; onMath: () => void }) {
  const s = useEditorState({ editor: ed, selector: ({ editor: e }) => ({ b: e.isActive('bold'), i: e.isActive('italic'), h: e.isActive('highlight'), hd: e.isActive('heading'), ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), q: e.isActive('blockquote'), sel: !e.state.selection.empty }) })
  const c = () => ed.chain().focus()
  const B = (on: boolean | undefined, label: string, run: () => void, icon: ReactNode) => <button type="button" className="tool" tabIndex={-1} aria-label={label} title={label} aria-pressed={on} onMouseDown={e => e.preventDefault()} onClick={run}>{icon}</button>
  return (
    <div className="bar" role="toolbar" aria-label="Formatting">
      {cloze && <button type="button" className="tool text" title="Hide the selected words (⌘⇧C)" disabled={!s.sel} onMouseDown={e => e.preventDefault()} onClick={() => hide(ed)}><EyeOff size={15} />Hide</button>}
      {B(s.b, 'Bold', () => c().toggleBold().run(), <Bold size={15} />)}{B(s.i, 'Italic', () => c().toggleItalic().run(), <Italic size={15} />)}{B(s.h, 'Highlight', () => c().toggleHighlight().run(), <Highlighter size={15} />)}
      {!cloze && <>{B(s.hd, 'Heading', () => c().toggleHeading({ level: 3 }).run(), <Heading size={15} />)}{B(s.ul, 'Bulleted list', () => c().toggleBulletList().run(), <List size={15} />)}{B(s.ol, 'Numbered list', () => c().toggleOrderedList().run(), <ListOrdered size={15} />)}{B(s.q, 'Quote', () => c().toggleBlockquote().run(), <Quote size={15} />)}</>}
      {B(undefined, 'Formula', onMath, <Sigma size={15} />)}
      {extra}
    </div>
  )
}

const PARTS: [string, string, string][] = [['Fraction', '\\frac{a}{b}', '\\frac{a}{b}'], ['Power', 'x^2', 'x^{2}'], ['Subscript', 'x_1', 'x_{1}'], ['Square root', '\\sqrt{x}', '\\sqrt{x}'], ['Sum', '\\sum', '\\sum_{i=1}^{n} '], ['Integral', '\\int', '\\int_{a}^{b} f(x)\\,dx'], ['Matrix', '\\left[\\begin{smallmatrix}a&b\\\\c&d\\end{smallmatrix}\\right]', '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}'], ['Vector', '\\vec{v}', '\\vec{v}'], ['Pi', '\\pi', '\\pi '], ['Theta', '\\theta', '\\theta '], ['Less than or equal to', '\\le', '\\le '], ['Not equal', '\\ne', '\\ne '], ['Arrow', '\\to', '\\to ']]
function Formula({ start, onClose, onPut }: { start: Edit; onClose: () => void; onPut: (latex: string, block: boolean) => void }) {
  const [v, setV] = useState(start.latex), [block, setBlock] = useState(start.block), box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  const add = (t: string) => { const b = box.current!, at = b.selectionStart; setV(v.slice(0, at) + t + v.slice(b.selectionEnd)); setTimeout(() => { b.focus(); b.setSelectionRange(at + t.length, at + t.length) }) }
  const done = () => { if (v.trim() || start.pos !== null) onPut(v.trim(), block) }
  return (
    <Dialog title="Formula" onClose={onClose} footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={!v.trim() && start.pos === null} onClick={done}>{start.pos === null ? 'Add formula' : v.trim() ? 'Save' : 'Remove'}</button></>}>
      <div className="symbols">{PARTS.map(([n, show, put]) => <button key={n} aria-label={n} title={n} onClick={() => add(put)} dangerouslySetInnerHTML={{ __html: formula(show) }} />)}</div>
      <textarea ref={box} rows={3} aria-label="Formula" placeholder="Press a symbol, or type one like \frac{1}{2}" value={v} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); done() } }} />
      <div className="preview" aria-label="Preview" dangerouslySetInnerHTML={{ __html: v.trim() ? formula(v, true) : '' }} />
      <label className="row"><input type="checkbox" checked={block} onChange={e => setBlock(e.target.checked)} />Put it on its own line</label>
    </Dialog>
  )
}
