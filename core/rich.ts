const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (s: string): string => s.split(/(\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|`[^`\n]+`)/).map((p, i) => {
  if (!(i % 2)) return esc(p).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')
  if (p[0] === '`') return `<code>${esc(p.slice(1, -1))}</code>`
  const x = esc(p.slice(2, -2).trim())
  return p[1] === '(' ? `<span data-type="inline-math" data-latex="${x}"></span>` : `<span data-type="block-math" data-latex="${x}"></span>`
}).join('')
export const rich = (text: string): string => text.replace(/\r/g, '').split(/(```[\s\S]*?(?:```|$))/).map((p, i) => i % 2 ? `<pre><code>${esc(p.replace(/^```\w*\n?/, '').replace(/\n?```$/, ''))}</code></pre>`
  : p.trim().split(/\n{2,}/).filter(x => x.trim()).map(b => { const l = b.trim().split('\n'); return l.length > 1 && l.every(x => /^\s*[-•]\s+/.test(x)) ? `<ul>${l.map(x => `<li>${inline(x.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>` : `<p>${inline(b.trim())}</p>` }).join('')).join('')
export const RICH = 'Write math between \\( and \\), or \\[ and \\] on its own line, in LaTeX. Put code between triple backticks. Otherwise use plain text without headings.'
