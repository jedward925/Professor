import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Extension, mergeAttributes, Node, type ChainedCommands, type Range } from '@tiptap/core'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { DOMSerializer, type Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import { ArrowDown, ArrowUp, AtSign, Bold, CalendarDays, ChevronRight, Code, Copy, EyeOff, GripVertical, Heading, Heading1, Heading2, Heading3, Highlighter, ImagePlus, Italic, Layers, Lightbulb, Link2, List, ListChecks, ListOrdered, Minus, Pilcrow, Quote, Sigma, SquareCode, Strikethrough, Table2, Trash2, Underline, Columns2, Rows2, type LucideIcon } from 'lucide-react'
import type { Hit } from '../core/types.ts'
import { api, attempt } from './api.ts'
import { clean, formula } from './html.tsx'
import { isImage, photo } from './pics.ts'
import { Dialog } from './ui.tsx'

export function hide(ed: Editor) {
  const { from, to, empty } = ed.state.selection
  if (empty) return false
  const used = [...ed.state.doc.textBetween(0, ed.state.doc.content.size, ' ').matchAll(/\{\{c(\d+)::/g)].map(m => +m[1])
  return ed.chain().focus().command(({ tr }) => { tr.insertText('}}', to).insertText(`{{c${Math.max(0, ...used) + 1}::`, from); return true }).run()
}
interface Edit { latex: string; block: boolean; pos: number | null }
export interface Command { name: string; also?: string; icon: LucideIcon; keys?: string; run: (c: ChainedCommands, ed: Editor) => unknown }
interface Choice { name: string; sub?: string; icon?: LucideIcon; keys?: string; pick: () => void }

const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  parseHTML: () => [{ tag: 'div[data-type="callout"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout' }), 0],
})
const DEEP = 8, LISTS = ['bulletList', 'orderedList', 'taskList']
const inset = (n?: PmNode | null): number => n?.attrs.indent ?? 0
const inList = (ed: Editor) => { const { $from } = ed.state.selection; for (let d = $from.depth; d > 0; d--) if (LISTS.includes($from.node(d).type.name)) return { pos: $from.before(d), node: $from.node(d), item: $from.node(d + 1)?.type.name } ; return null }
function shiftIn(ed: Editor, by: 1 | -1, lines: boolean): boolean {
  const { state } = ed, l = inList(ed), set = (list: [number, PmNode][]) => { const tr = state.tr; for (const [pos, n] of list) { const to = Math.max(0, Math.min(DEEP, inset(n) + by)); if (to !== inset(n)) tr.setNodeAttribute(pos, 'indent', to) } if (tr.docChanged) ed.view.dispatch(tr.scrollIntoView()) }
  if (ed.isActive('table')) return false
  if (ed.isActive('codeBlock')) return by > 0 && lines ? ed.commands.insertContent('  ') : lines
  if (l?.item) {
    if (by > 0 ? !ed.commands.sinkListItem(l.item) : inset(l.node) > 0) set([[l.pos, l.node]])
    else if (by < 0) ed.commands.liftListItem(l.item)
    return true
  }
  const found: [number, PmNode][] = []
  state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => { if (n.type.spec.attrs && 'indent' in n.attrs && !(n.type.name === 'paragraph' && !lines)) { found.push([pos, n]); return !LISTS.includes(n.type.name) } })
  if (!lines && !found.length) return false
  set(found)
  return true
}
const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes: () => [{ types: ['paragraph', 'heading', ...LISTS], attributes: { indent: { default: 0, parseHTML: e => Math.max(0, Math.min(DEEP, parseInt(e.getAttribute('data-indent') ?? '') || 0)), renderHTML: a => a.indent ? { 'data-indent': a.indent } : {} } } }],
  addProseMirrorPlugins: () => [new Plugin({
    key: new PluginKey('indent'),
    appendTransaction: (trs, _, state) => {
      if (!trs.some(t => t.docChanged)) return null
      const found: { pos: number; by: number; first: boolean; item: number }[] = []
      state.doc.descendants((n, pos, parent, i) => { if (inset(n) && n.isTextblock && parent && /^(listItem|taskItem)$/.test(parent.type.name)) found.push({ pos, by: inset(n), first: i === 0, item: pos - 1 }) })
      if (!found.length) return null
      const tr = state.tr
      for (const f of found.reverse()) {
        tr.setNodeAttribute(f.pos, 'indent', 0)
        if (!f.first) continue
        const $i = tr.doc.resolve(f.item), list = $i.parent
        if ($i.index() === 0) tr.setNodeAttribute($i.before(), 'indent', Math.min(DEEP, inset(list) + f.by))
        else { tr.split(f.item); tr.setNodeAttribute(f.item + 1, 'indent', Math.min(DEEP, inset(list) + f.by)) }
      }
      return tr
    },
  })],
})
const keep = (c: ChainedCommands, ed: Editor) => { const { $from, $to } = ed.state.selection; return $from.depth === 1 && $to.depth === 1 && $from.parent.type.name === 'paragraph' ? c : c.clearNodes() }
const level = (n: 1 | 2 | 3) => (c: ChainedCommands) => c.clearNodes().setHeading({ level: n }).run()
export const TURN: Command[] = [
  { name: 'Text', also: 'paragraph plain', icon: Pilcrow, run: c => c.clearNodes().setParagraph().run() },
  { name: 'Heading 1', also: 'title big h1', icon: Heading1, keys: '#', run: level(1) }, { name: 'Heading 2', also: 'title medium h2', icon: Heading2, keys: '##', run: level(2) }, { name: 'Heading 3', also: 'title small h3', icon: Heading3, keys: '###', run: level(3) },
  { name: 'Bulleted list', also: 'points unordered', icon: List, keys: '-', run: (c, ed) => keep(c, ed).toggleBulletList().run() }, { name: 'Numbered list', also: 'ordered steps', icon: ListOrdered, keys: '1.', run: (c, ed) => keep(c, ed).toggleOrderedList().run() }, { name: 'Checklist', also: 'todo to-do task checkbox', icon: ListChecks, keys: '[]', run: (c, ed) => keep(c, ed).toggleTaskList().run() },
  { name: 'Toggle', also: 'collapse fold details', icon: ChevronRight, run: c => c.clearNodes().setDetails().updateAttributes('details', { open: true }).run() }, { name: 'Quote', also: 'blockquote citation', icon: Quote, keys: '>', run: c => c.clearNodes().setBlockquote().run() }, { name: 'Callout', also: 'box important tip key idea', icon: Lightbulb, run: c => c.clearNodes().wrapIn('callout').run() },
  { name: 'Code', also: 'block program', icon: SquareCode, keys: '```', run: c => c.clearNodes().setCodeBlock().run() },
]

function spot(ed: Editor, y: number): { pos: number; el: HTMLElement } | null {
  const inside = (pos: number) => { const el = ed.view.nodeDOM(pos); if (!(el instanceof HTMLElement)) return null; const r = el.getBoundingClientRect(); return y >= r.top - 3 && y <= r.bottom + 3 ? el : null }
  const dig = (parent: PmNode, start: number): { pos: number; el: HTMLElement } | null => {
    let hit: { pos: number; el: HTMLElement } | null = null
    parent.forEach((n, at) => {
      if (hit) return
      const pos = start + at, el = inside(pos)
      if (!el) return
      hit = /List$/.test(n.type.name) ? dig(n, pos + 1) ?? { pos, el } : { pos, el }
      const lists: [PmNode, number][] = []
      if (/^(listItem|taskItem)$/.test(n.type.name)) n.forEach((k, o) => { if (/List$/.test(k.type.name)) lists.push([k, pos + 1 + o]) })
      for (const [k, p] of lists) if (inside(p)) hit = dig(k, p + 1) ?? hit
    })
    return hit
  }
  return dig(ed.state.doc, 0)
}
export const PIECE = 'application/x-professor-piece'
function gap(ed: Editor, y: number): number {
  const s = spot(ed, y), doc = ed.state.doc
  if (s) { const r = s.el.getBoundingClientRect(); return y < (r.top + r.bottom) / 2 ? s.pos : s.pos + (doc.nodeAt(s.pos)?.nodeSize ?? 0) }
  let to = doc.content.size, found = false
  doc.forEach((_, at) => { const el = ed.view.nodeDOM(at); if (!found && el instanceof HTMLElement && el.getBoundingClientRect().top > y) { to = at; found = true } })
  return to
}
function byHeight(ed: Editor) {
  const v = ed.view, find = v.posAtCoords.bind(v)
  let whole = false
  const see = (e: DragEvent) => { whole = !!e.dataTransfer?.types.includes(PIECE) }, end = () => { whole = false }, late = () => setTimeout(end)
  v.posAtCoords = c => whole ? { pos: gap(ed, c.top), inside: -1, affinity: 1 } : find(c)
  v.dom.addEventListener('dragover', see, true); v.dom.addEventListener('drop', see, true); v.dom.addEventListener('drop', late); v.dom.addEventListener('dragleave', end)
}
function current(ed: Editor): { from: number; to: number; node: PmNode; index: number; parent: PmNode } | null {
  const { $from } = ed.state.selection, sel = ed.state.selection
  if (sel instanceof NodeSelection) return { from: sel.from, to: sel.to, node: sel.node, index: $from.index(), parent: $from.parent }
  for (let d = $from.depth; d > 0; d--) if (d === 1 || /^(listItem|taskItem)$/.test($from.node(d).type.name)) return { from: $from.before(d), to: $from.after(d), node: $from.node(d), index: $from.index(d - 1), parent: $from.node(d - 1) }
  return null
}
function leave(ed: Editor): boolean {
  const { $from, empty } = ed.state.selection, d = $from.depth, box = d > 2 ? $from.node(d - 1) : null, blank = (n?: PmNode | null) => n?.type.name === 'paragraph' && !n.content.size
  if (empty && $from.parent.type.name === 'detailsSummary' && $from.parentOffset === $from.parent.content.size && $from.node(d - 1).attrs.open && blank($from.node(d - 1).lastChild?.firstChild)) return ed.commands.setTextSelection($from.after() + 2)
  if (!empty || !box || box.type.name !== 'detailsContent' || !blank($from.parent)) return false
  const at = $from.index(d - 1)
  if (!at || !Array.from({ length: box.childCount - at }, (_, i) => box.child(at + i)).every(blank)) return false
  const after = $from.after(d - 2), tr = ed.state.tr.insert(after, ed.schema.nodes.paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, after + 1)).delete($from.before(d), $from.end(d - 1))
  ed.view.dispatch(tr.scrollIntoView())
  return true
}
function shiftBlock(ed: Editor, dir: -1 | 1): boolean {
  const b = current(ed), next = b && b.parent.maybeChild(b.index + dir)
  if (!b || !next) return true
  const to = dir < 0 ? b.from - next.nodeSize : b.from + next.nodeSize, at = ed.state.selection.from - b.from, tr = ed.state.tr.delete(b.from, b.to).insert(to, b.node)
  tr.setSelection(ed.state.selection instanceof NodeSelection ? NodeSelection.create(tr.doc, to) : TextSelection.near(tr.doc.resolve(to + at)))
  ed.view.dispatch(tr.scrollIntoView())
  return true
}
const double = (ed: Editor) => { const b = current(ed); if (b) ed.view.dispatch(ed.state.tr.insert(b.to, b.node).scrollIntoView()); return true }
const WHAT: Partial<Record<Hit['kind'], string>> = { course: 'Course', lesson: 'Lesson', page: 'Notebook', book: 'Book' }

interface Props { html: string; onChange: (html: string) => void; placeholder?: string; label: string; cloze?: boolean; autoFocus?: boolean; bar?: boolean; blocks?: boolean; onReady?: (e: Editor) => void; onLink?: (href: string) => void; onCard?: (text: string) => void; extra?: ReactNode; more?: Command[] }
export function RichText({ html, onChange, placeholder = '', label, cloze, autoFocus, bar, blocks, onReady, onLink, onCard, extra, more }: Props) {
  const change = useRef(onChange), link = useRef(onLink), last = useRef(html), added = useRef(more), [math, setMath] = useState<Edit | null>(null), root = useRef<HTMLDivElement>(null), files = useRef<HTMLInputElement>(null)
  const [pop, setPop] = useState<{ kind: '/' | '@'; props: SuggestionProps<any, any> } | null>(null), keys = useRef<((e: KeyboardEvent) => boolean) | null>(null), [grip, setGrip] = useState<{ pos: number; top: number; left: number } | null>(null), [block, setBlock] = useState<DOMRect | null>(null), [bare, setBare] = useState(false)
  change.current = onChange; link.current = onLink; added.current = more
  const pics = async (list: File[], at?: number) => { for (const f of list.filter(isImage)) await attempt(async () => { const file = await api.addPic(await photo(f)); const e = edRef.current; if (!e || e.isDestroyed) return; const node = { type: 'image', attrs: { src: '/pics/' + file } }; if (at === undefined) e.chain().focus().insertContent(node).run(); else e.chain().focus().insertContentAt(Math.min(at, e.state.doc.content.size), node).run() }) }
  const edRef = useRef<Editor | null>(null), picsRef = useRef(pics)
  picsRef.current = pics
  const commands = (e: Editor): Command[] => [...added.current ?? [], ...TURN,
    { name: 'Table', also: 'grid rows columns', icon: Table2, run: c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    ...e.isActive('table') ? [{ name: 'Add a row', also: 'table', icon: Rows2, run: (c: ChainedCommands) => c.addRowAfter().run() }, { name: 'Add a column', also: 'table', icon: Columns2, run: (c: ChainedCommands) => c.addColumnAfter().run() }, { name: 'Delete row', also: 'table remove', icon: Minus, run: (c: ChainedCommands) => c.deleteRow().run() }, { name: 'Delete column', also: 'table remove', icon: Minus, run: (c: ChainedCommands) => c.deleteColumn().run() }] : [],
    ...bar ? [] : [{ name: 'Picture', also: 'image photo', icon: ImagePlus, run: (c: ChainedCommands) => { c.run(); files.current?.click() } }],
    { name: 'Formula', also: 'math equation latex', icon: Sigma, run: c => { c.run(); setMath({ latex: '', block: false, pos: null }) } }, { name: 'Divider', also: 'line rule separator', icon: Minus, keys: '---', run: c => c.setHorizontalRule().run() },
    { name: 'Link to a lesson or book', also: 'mention connect page', icon: AtSign, keys: '@', run: c => c.insertContent('@').run() },
    { name: 'Today’s date', also: 'today day', icon: CalendarDays, run: c => c.insertContent(new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) + ' ').run() }]
  const ed = useEditor({
    extensions: useMemo(() => [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, isAllowedUri: u => /^(https?:|#\/)/i.test(u) }, dropcursor: { width: 3, class: 'dropline' } }), Highlight, Callout, Indent, TaskList, TaskItem.configure({ nested: true }), TableKit.configure({ table: { resizable: false } }), Image, Details.configure({ persist: true, openWithoutDelay: true }), DetailsSummary, DetailsContent,
      Placeholder.configure({ includeChildren: true, placeholder: ({ editor, node, pos }) => { if (node.type.name === 'heading') return `Heading ${node.attrs.level}`; if (node.type.name === 'detailsSummary') return 'Toggle'; if (editor.isEmpty) return placeholder; return blocks && node.type.name === 'paragraph' && /^(doc|callout|detailsContent)$/.test(editor.state.doc.resolve(pos).parent.type.name) ? 'Press / for commands' : '' } }),
      InlineMath.configure({ katexOptions: { throwOnError: false }, onClick: (n, pos) => setMath({ latex: n.attrs.latex, block: false, pos }) }), BlockMath.configure({ katexOptions: { throwOnError: false }, onClick: (n, pos) => setMath({ latex: n.attrs.latex, block: true, pos }) }),
      Extension.create({
        name: 'menus', priority: 1000,
        addKeyboardShortcuts() { return { Enter: () => leave(this.editor), Tab: () => keys.current ? false : shiftIn(this.editor, 1, !!(blocks || bar)), 'Shift-Tab': () => shiftIn(this.editor, -1, !!(blocks || bar)), Backspace: () => { const { selection: s } = this.editor.state, n = s.$from.parent; return s.empty && !s.$from.parentOffset && inset(n) > 0 && !inList(this.editor) && shiftIn(this.editor, -1, true) }, 'Mod-d': () => double(this.editor), 'Mod-Shift-ArrowUp': () => shiftBlock(this.editor, -1), 'Mod-Shift-ArrowDown': () => shiftBlock(this.editor, 1) } },
        addProseMirrorPlugins() {
          const render = (kind: '/' | '@') => () => ({ onStart: (props: SuggestionProps) => setPop({ kind, props }), onUpdate: (props: SuggestionProps) => setPop({ kind, props }), onExit: () => setPop(null), onKeyDown: ({ event }: { event: KeyboardEvent }) => event.key !== 'Escape' && !!keys.current?.(event) })
          const plain = ({ state, range }: { state: Editor['state']; range: Range }) => { const p = state.doc.resolve(range.from).parent.type; return !p.spec.code }
          return [
            Suggestion<Command>({ editor: this.editor, pluginKey: new PluginKey('slash'), char: '/', allowSpaces: true, allow: plain, items: ({ query, editor }) => { const q = query.toLowerCase().trim(); return q.length > 20 || /^\s/.test(query) ? [] : commands(editor).filter(c => !q || `${c.name} ${c.also ?? ''}`.toLowerCase().split(/\s+/).some((w, i, l) => l.slice(i).join(' ').startsWith(q))) }, command: ({ editor, range, props }) => props.run(editor.chain().focus().deleteRange(range), editor), render: render('/') as never }),
            Suggestion<Hit>({ editor: this.editor, pluginKey: new PluginKey('at'), char: '@', allowSpaces: true, allow: plain, items: async ({ query }) => query.trim() ? (await api.seek(query).catch(() => [])).filter(h => WHAT[h.kind]).slice(0, 8) : [], command: ({ editor, range, props }) => editor.chain().focus().insertContentAt(range, [{ type: 'text', text: props.title, marks: [{ type: 'link', attrs: { href: '#/' + props.to } }] }, { type: 'text', text: ' ' }]).unsetMark('link').run(), render: render('@') as never }),
          ]
        },
      }),
    ], []),
    content: clean(html), autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { 'aria-label': label, role: 'textbox', 'aria-multiline': 'true', class: 'html' },
      handleClick: (_, __, e) => { const h = (e.target as HTMLElement).closest('a')?.getAttribute('href'); if (!h) return false; if (h.startsWith('#/')) { if (link.current) link.current(h); else location.hash = h; return true } if (e.metaKey) { window.open(h); return true } return false },
      handlePaste: (_, e) => { const f = [...e.clipboardData?.files ?? []].filter(isImage); if (bar || !f.length || e.clipboardData?.getData('text/plain')) return false; picsRef.current(f); return true },
      handleDrop: (v, e) => { const f = [...e.dataTransfer?.files ?? []].filter(isImage); if (bar || !f.length) return false; e.preventDefault(); picsRef.current(f, v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos); return true },
      transformPastedHTML: h => clean(h),
    },
    onUpdate: ({ editor }) => { const v = editor.isEmpty ? '' : editor.getHTML(); last.current = v; change.current(v); setGrip(null) },
  })
  edRef.current = ed
  useEffect(() => { if (ed) { byHeight(ed); onReady?.(ed) } }, [ed])
  useEffect(() => { if (ed && html !== last.current) { last.current = html; ed.commands.setContent(clean(html), { emitUpdate: false }) } }, [html, ed])
  if (!ed) return null
  const put = (latex: string, own: boolean) => {
    const c = ed.chain().focus(), pos = math!.pos
    if (pos === null) (own ? c.insertBlockMath({ latex }) : c.insertInlineMath({ latex })).run()
    else if (!latex) c.setNodeSelection(pos).deleteSelection().run()
    else if (own !== math!.block) c.setNodeSelection(pos).deleteSelection().insertContent({ type: own ? 'blockMath' : 'inlineMath', attrs: { latex } }).run()
    else (own ? c.updateBlockMath({ latex, pos }) : c.updateInlineMath({ latex, pos })).run()
    setMath(null)
  }
  const onMath = () => setMath({ latex: ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to, ' ').trim(), block: false, pos: null })
  const choices: Choice[] = !pop ? [] : pop.kind === '/' ? (pop.props.items as Command[]).map(c => ({ name: c.name, icon: c.icon, keys: c.keys, pick: () => pop.props.command(c) })) : (pop.props.items as Hit[]).map(h => ({ name: h.title, sub: [WHAT[h.kind], h.sub].filter(Boolean).join(' · '), pick: () => pop.props.command(h) }))
  const over = (e: React.MouseEvent) => { if (!blocks || block || e.buttons) return; const s = spot(ed, e.clientY), box = root.current!.getBoundingClientRect(); if (!s) return setGrip(null); const r = s.el.getBoundingClientRect(), line = Math.min(r.height, parseFloat(getComputedStyle(s.el).lineHeight) || 24), next = { pos: s.pos, top: r.top - box.top + Math.max(0, (line - 24) / 2) + (/^(P|LI|UL|OL|H\d)$/.test(s.el.tagName) ? 0 : 2), left: r.left - box.left - (s.el.tagName === 'LI' && !s.el.dataset.checked ? 42 : 24) }; if (grip?.pos !== next.pos || grip.top !== next.top) setGrip(next) }
  const select = () => { if (grip) ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, grip.pos))) }
  const lift = (e: React.DragEvent) => {
    if (!grip) return
    select()
    const s = ed.state.selection as NodeSelection, box = document.createElement('div'), el = ed.view.nodeDOM(grip.pos)
    box.append(DOMSerializer.fromSchema(ed.schema).serializeNode(s.node))
    e.dataTransfer.clearData(); e.dataTransfer.setData(PIECE, '1'); e.dataTransfer.setData('text/html', box.innerHTML); e.dataTransfer.setData('text/plain', s.node.textContent); e.dataTransfer.effectAllowed = 'copyMove'
    if (el instanceof HTMLElement) e.dataTransfer.setDragImage(el, 0, 0)
    ed.view.dragging = { slice: s.content(), move: true } as never
  }
  const act = (f: () => unknown) => () => { setBlock(null); setGrip(null); f() }, inText = () => { const { selection: s, doc, tr } = ed.state; if (s instanceof NodeSelection) ed.view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(s.from + 1)))) }
  const blockMenu: Choice[] = [{ name: 'Duplicate', icon: Copy, keys: '⌘D', pick: act(() => double(ed)) }, { name: 'Move up', icon: ArrowUp, keys: '⌘⇧↑', pick: act(() => { shiftBlock(ed, -1); ed.view.focus() }) }, { name: 'Move down', icon: ArrowDown, keys: '⌘⇧↓', pick: act(() => { shiftBlock(ed, 1); ed.view.focus() }) }, { name: 'Delete', icon: Trash2, pick: act(() => ed.chain().focus().deleteSelection().run()) }, ...TURN.map((c): Choice => ({ name: c.name, sub: '', icon: c.icon, pick: act(() => { inText(); c.run(ed.chain().focus(), ed) }) }))]
  return (
    <div className={'rich' + (blocks ? ' blocks' : '')} ref={root} onMouseMove={over} onMouseLeave={() => { if (!block) setGrip(null) }} onScrollCapture={() => { if (grip && !block) setGrip(null) }} onKeyDown={e => { if (cloze && e.metaKey && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); hide(ed) } }}>
      {(cloze || bar) ? <Bar ed={ed} cloze={cloze} extra={extra} onMath={onMath} /> : extra ? <div className="bar">{extra}</div> : null}
      <EditorContent className="paper" editor={ed} />
      {grip && <button type="button" className="grip" style={{ top: grip.top, left: Math.max(-2, grip.left) }} draggable tabIndex={-1} aria-label="Move or change this block" title="Drag to move, click for more" onDragStart={lift} onDragEnd={() => { ed.view.dragging = null; setGrip(null) }} onClick={e => { select(); setBlock(e.currentTarget.getBoundingClientRect()) }}><GripVertical size={15} /></button>}
      {block && <Popup label="Block" list={blockMenu} at={() => block} root={root} split={4} onClose={() => { setBlock(null); ed.view.focus() }} grab />}
      {pop && (choices.length > 0 ? <Popup key={pop.kind} label={pop.kind === '/' ? 'Commands' : 'Link to'} list={choices} at={() => pop.props.clientRect?.() ?? null} root={root} keys={keys} /> : pop.kind === '@' && !pop.props.query && <Popup label="Link to" list={[]} at={() => pop.props.clientRect?.() ?? null} root={root} keys={keys}><p className="quiet">Type the name of a lesson, book or course</p></Popup>)}
      {!cloze && !bar && !pop && !block && !math && !bare && <Float ed={ed} root={root} onMath={onMath} onCard={onCard} cloze={cloze} onHide={() => setBare(true)} />}
      {bare && <Reset ed={ed} onReset={() => setBare(false)} />}
      <input ref={files} type="file" accept="image/*,.heic" multiple hidden aria-label="Pictures" onChange={e => { pics([...e.target.files ?? []]); e.target.value = '' }} />
      {math && <Formula start={math} onClose={() => setMath(null)} onPut={put} />}
    </div>
  )
}
function Reset({ ed, onReset }: { ed: Editor; onReset: () => void }) { useEffect(() => { ed.on('selectionUpdate', onReset); return () => { ed.off('selectionUpdate', onReset) } }, [ed]); return null }

const edge = (root: React.RefObject<HTMLDivElement | null>) => { const b = (root.current?.closest('.side, dialog, main, .sheet-page') ?? document.body).getBoundingClientRect(); return { left: Math.max(6, b.left + 4), right: Math.min(innerWidth - 6, b.right - 4) } }
function Popup({ label, list, at, root, keys, split, onClose, grab, children }: { label: string; list: Choice[]; at: () => DOMRect | null; root: React.RefObject<HTMLDivElement | null>; keys?: React.RefObject<((e: KeyboardEvent) => boolean) | null>; split?: number; onClose?: () => void; grab?: boolean; children?: ReactNode }) {
  const [on, setOn] = useState(0), box = useRef<HTMLDivElement>(null), sig = list.map(c => c.name).join('|')
  useEffect(() => setOn(0), [sig])
  const key = (e: KeyboardEvent | React.KeyboardEvent) => {
    if (!list.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { setOn(i => (i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length); return true }
    if (e.key === 'Enter' || e.key === 'Tab') { list[Math.min(on, list.length - 1)].pick(); return true }
    return false
  }
  if (keys) keys.current = key
  useEffect(() => () => { if (keys) keys.current = null }, [])
  useLayoutEffect(() => {
    const b = box.current!, r = at(), e = edge(root)
    if (!r) return
    const h = b.offsetHeight, below = innerHeight - r.bottom - 10
    b.style.left = `${Math.max(e.left, Math.min(r.left, e.right - b.offsetWidth))}px`
    b.style.top = `${below >= h || below > r.top ? Math.min(r.bottom + 5, Math.max(6, innerHeight - h - 6)) : Math.max(6, r.top - h - 5)}px`
  })
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [on])
  useEffect(() => { if (!grab) return; box.current?.focus(); const f = (e: MouseEvent) => { if (!box.current?.contains(e.target as globalThis.Node)) onClose?.() }; addEventListener('mousedown', f, true); return () => removeEventListener('mousedown', f, true) }, [])
  return (
    <div ref={box} className="popup" role="listbox" aria-label={label} tabIndex={-1} onKeyDown={grab ? e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose?.() } else if (key(e)) { e.preventDefault(); e.stopPropagation() } } : undefined}>
      {children}{list.map((c, i) => <div key={c.name + i}>{split === i && <small className="cap">Turn into</small>}<button type="button" role="option" tabIndex={-1} aria-selected={i === on} onMouseDown={e => e.preventDefault()} onMouseMove={() => { if (on !== i) setOn(i) }} onClick={c.pick}>{c.icon && <c.icon size={17} strokeWidth={1.7} />}<span className="grow"><span className="clip">{c.name}</span>{c.sub && <small className="clip">{c.sub}</small>}</span>{c.keys && <kbd>{c.keys}</kbd>}</button></div>)}
    </div>
  )
}

function Float({ ed, root, onMath, onCard, cloze, onHide }: { ed: Editor; root: React.RefObject<HTMLDivElement | null>; onMath: () => void; onCard?: (text: string) => void; cloze?: boolean; onHide: () => void }) {
  const s = useEditorState({ editor: ed, selector: ({ editor: e }) => ({ on: e.isFocused && !e.state.selection.empty && e.state.selection instanceof TextSelection && !e.isActive('codeBlock') && !!e.state.doc.textBetween(e.state.selection.from, e.state.selection.to).trim(), from: e.state.selection.from, to: e.state.selection.to, b: e.isActive('bold'), i: e.isActive('italic'), u: e.isActive('underline'), s: e.isActive('strike'), c: e.isActive('code'), h: e.isActive('highlight'), l: e.isActive('bulletList'), a: e.getAttributes('link').href as string | undefined }) })
  const [down, setDown] = useState(false), [url, setUrl] = useState<string | null>(null), box = useRef<HTMLDivElement>(null), on = (s.on || url !== null) && !down
  useEffect(() => { const d = (e: MouseEvent) => { if (!box.current?.contains(e.target as globalThis.Node)) { setDown(true); setUrl(null) } }, u = () => setTimeout(() => setDown(false)); addEventListener('mousedown', d); addEventListener('mouseup', u); return () => { removeEventListener('mousedown', d); removeEventListener('mouseup', u) } }, [])
  useEffect(() => { const f = () => { if (ed.isFocused && !ed.state.selection.empty) setUrl(ed.getAttributes('link').href ?? '') }; addEventListener('professor-link', f); return () => removeEventListener('professor-link', f) }, [ed])
  useEffect(() => { setUrl(null) }, [s.from, s.to])
  useLayoutEffect(() => {
    const b = box.current
    if (!b || !on) return
    const set = () => {
    const x = ed.view.coordsAtPos(s.from), y = ed.view.coordsAtPos(s.to), e = edge(root), p = ed.view.dom.closest('.paper, .sheet-page, main')?.getBoundingClientRect()
    b.style.visibility = p && (y.bottom < p.top || x.top > p.bottom) ? 'hidden' : ''
    b.style.left = `${Math.max(e.left, Math.min((x.top === y.top ? (x.left + y.left) / 2 : x.left) - b.offsetWidth / 2, e.right - b.offsetWidth))}px`
    b.style.top = `${x.top - b.offsetHeight - 8 > 50 ? x.top - b.offsetHeight - 8 : y.bottom + 8}px`
    }
    set()
    addEventListener('scroll', set, true)
    return () => removeEventListener('scroll', set, true)
  })
  if (!on) return null
  const c = () => ed.chain().focus(), B = (active: boolean, name: string, run: () => void, I: LucideIcon) => <button type="button" className="tool" tabIndex={-1} aria-label={name} title={name} aria-pressed={active} onMouseDown={e => e.preventDefault()} onClick={run}><I size={15} /></button>
  const setLink = () => { const v = url!.trim(); if (!v) c().extendMarkRange('link').unsetLink().run(); else c().extendMarkRange('link').setLink({ href: /^(https?:|#\/)/i.test(v) ? v : 'https://' + v }).run(); setUrl(null) }
  return (
    <div className="float" ref={box} role="toolbar" aria-label="Selected text" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setUrl(null); onHide(); ed.view.focus() } }}>
      {url !== null ? <form className="row" onSubmit={e => { e.preventDefault(); e.stopPropagation(); setLink() }}><input autoFocus aria-label="Link address" placeholder="Paste a link" value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); setLink() } }} /><button type="button" onClick={setLink}>{url.trim() ? 'Link' : 'Remove'}</button></form> : <>
        {B(s.b, 'Bold', () => c().toggleBold().run(), Bold)}{B(s.i, 'Italic', () => c().toggleItalic().run(), Italic)}{B(s.u, 'Underline', () => c().toggleUnderline().run(), Underline)}{B(s.s, 'Strike through', () => c().toggleStrike().run(), Strikethrough)}{B(s.c, 'Code text', () => c().toggleCode().run(), Code)}{B(s.h, 'Highlight', () => c().toggleHighlight().run(), Highlighter)}{!cloze && B(s.l, 'Bulleted list', () => c().toggleBulletList().run(), List)}{B(!!s.a, 'Link (⌘K)', () => setUrl(s.a ?? ''), Link2)}{!cloze && B(false, 'Turn into a formula', onMath, Sigma)}
        {onCard && <button type="button" className="tool text" tabIndex={-1} onMouseDown={e => e.preventDefault()} aria-label="Make a card" title="Make a card" onClick={() => onCard(ed.state.doc.textBetween(s.from, s.to, '\n'))}><Layers size={14} />Card</button>}</>}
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
