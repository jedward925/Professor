const un = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
interface Node { tag: string; attrs: Record<string, string>; kids: (Node | string)[] }
const VOID = new Set(['br', 'hr', 'img', 'input'])

export function parse(html: string): Node {
  const root: Node = { tag: '', attrs: {}, kids: [] }, stack = [root]
  for (const m of html.matchAll(/<(\/?)([a-z][a-z\d]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+|<)/gi)) {
    const top = stack.at(-1)!
    if (m[4] !== undefined) { top.kids.push(un(m[4])); continue }
    const tag = m[2].toLowerCase()
    if (m[1]) { const at = stack.findLastIndex(n => n.tag === tag); if (at > 0) stack.length = at; continue }
    const n: Node = { tag, attrs: Object.fromEntries([...m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(a => [a[1], un(a[2] ?? '')])), kids: [] }
    top.kids.push(n)
    if (!VOID.has(tag)) stack.push(n)
  }
  return root
}
const wrap = (s: string, by: string) => { const t = s.trim(); return t ? s.replace(t, () => by + t + by) : s }
const flat = (n: Node | string): string => typeof n === 'string' ? n : n.kids.map(flat).join('')
function inline(n: Node | string, pics: string): string {
  if (typeof n === 'string') return n.replace(/\s+/g, ' ')
  const all = () => n.kids.map(k => inline(k, pics)).join('')
  if (n.attrs['data-latex'] !== undefined) return `$${n.attrs['data-latex']}$`
  switch (n.tag) {
    case 'strong': case 'b': return wrap(all(), '**')
    case 'em': case 'i': return wrap(all(), '*')
    case 's': return wrap(all(), '~~')
    case 'mark': return wrap(all(), '==')
    case 'code': return '`' + flat(n) + '`'
    case 'br': return '\n'
    case 'img': return `![${n.attrs.alt ?? ''}](${pics}${(n.attrs.src ?? '').split('/').pop()})`
    case 'a': return /^https?:/.test(n.attrs.href ?? '') ? `[${all()}](${n.attrs.href})` : all()
    default: return all()
  }
}
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'table', 'details', 'div', 'img'])
const pad = (s: string, by: string, first = by) => s.split('\n').map((l, i) => l ? (i ? by : first) + l : l).join('\n')

function blocks(kids: (Node | string)[], pics: string): string {
  const out: string[] = []
  let run = ''
  const end = () => { if (run.trim()) out.push(run.trim()); run = '' }
  for (const n of kids) {
    if (typeof n === 'string' || !BLOCK.has(n.tag) && n.attrs['data-type'] !== 'block-math') { run += inline(n, pics); continue }
    end()
    const t = block(n, pics)
    if (t.trim()) out.push(t)
  }
  end()
  return out.join('\n\n')
}
function block(n: Node, pics: string): string {
  if (n.attrs['data-type'] === 'block-math') return `$$\n${n.attrs['data-latex']}\n$$`
  switch (n.tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': return '#'.repeat(+n.tag[1] + 1) + ' ' + n.kids.map(k => inline(k, pics)).join('').trim()
    case 'p': return n.kids.map(k => inline(k, pics)).join('').trim()
    case 'hr': return '---'
    case 'img': return inline(n, pics)
    case 'pre': return '```\n' + flat(n).replace(/\n$/, '') + '\n```'
    case 'blockquote': return blocks(n.kids, pics).split('\n').map(l => ('> ' + l).trimEnd()).join('\n')
    case 'ul': case 'ol': return n.kids.filter((k): k is Node => typeof k !== 'string').map((li, i) => { const box = li.attrs['data-checked'], mark = box !== undefined ? `- [${box === 'true' ? 'x' : ' '}] ` : n.tag === 'ol' ? `${i + +(n.attrs.start ?? 1)}. ` : '- '; return pad(blocks(li.kids.filter(k => typeof k === 'string' || k.tag !== 'label').flatMap(k => typeof k !== 'string' && k.tag === 'div' ? k.kids : [k]), pics).replace(/\n\n(?=\s*(- |\d+\. ))/g, '\n'), '   ', mark) }).join('\n')
    case 'details': { const head = n.kids.find((k): k is Node => typeof k !== 'string' && k.tag === 'summary'); return `**${head ? inline(head, pics).trim() : 'Details'}**\n\n${blocks(n.kids.filter(k => k !== head), pics)}`.trim() }
    case 'table': {
      const rows: string[][] = [], walk = (x: Node) => { for (const k of x.kids) if (typeof k !== 'string') { if (k.tag === 'tr') rows.push(k.kids.filter((c): c is Node => typeof c !== 'string').map(c => blocks(c.kids, pics).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|'))); else walk(k) } }
      walk(n)
      return rows.length ? [rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map(r => `| ${r.join(' | ')} |`).join('\n') : ''
    }
    default: return n.attrs['data-type'] === 'callout' ? blocks(n.kids, pics).split('\n').map(l => ('> ' + l).trimEnd()).join('\n') : blocks(n.kids, pics)
  }
}
export const markdown = (html: string, pics = '') => blocks(parse(html).kids, pics)
