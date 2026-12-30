import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from './db.ts'
import { markdown } from './markdown.ts'
import type { Week } from './types.ts'

const safe = (s: string) => s.replace(/[/\\:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^\.+/, '').trim().slice(0, 90).trim() || 'Untitled'
const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })

export function copyNotes(db: Db, pics: string, to: string): { files: number; changed: number } {
  if (!existsSync(to) || !statSync(to).isDirectory()) throw new Error('The folder for your note copies is no longer there. Choose another one in Settings.')
  const root = join(to, 'Professor notes'), used = new Set<string>()
  let files = 0, changed = 0
  const put = (dirs: string[], name: string, title: string, parts: string[], up: number) => {
    const at = join(root, ...dirs.map(safe)), body = parts.map(p => markdown(p, '../'.repeat(up) + 'Pictures/')).filter(Boolean).join('\n\n')
    if (!body) return
    let file = safe(name)
    for (let n = 2; used.has(join(at, file).toLowerCase()); n++) file = `${safe(name)} ${n}`
    used.add(join(at, file).toLowerCase())
    const text = `# ${title}\n\n${body}\n`, path = join(at, file + '.md')
    files++
    if (existsSync(path) && readFileSync(path, 'utf8') === text) return
    mkdirSync(at, { recursive: true }); writeFileSync(path, text); changed++
  }
  for (const c of db.all('select id, title, weeks from courses where trashed=0 order by id')) {
    const weeks: Week[] = JSON.parse(c.weeks), name = (n: number) => `Week ${String(n).padStart(2, '0')}`
    for (const p of db.all(`select week, html from pages where course_id=? and html<>'' order by week`, c.id)) put([c.title, 'Notebook'], `${name(p.week)} ${weeks.find(w => w.n === p.week)?.title ?? ''}`, weeks.find(w => w.n === p.week)?.title || name(p.week), [p.html], 2)
    for (const n of db.all(`select i.week, i.title, n.html from notes n join items i on i.id=n.item_id where n.course_id=? and n.html<>'' order by i.week, i.position`, c.id)) put([c.title, 'Rough notes'], `${name(n.week)} ${n.title}`, n.title, [n.html], 2)
  }
  for (const b of db.all('select id, title, author from books where trashed=0 order by id')) {
    const l = db.all('select html, spot from learned where book_id=? and trashed=0 order by id', b.id)
    put(['Books'], b.title, [b.title, b.author].filter(Boolean).join(', '), l.map(x => (x.spot ? `<p><strong>${x.spot.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</strong></p>` : '') + x.html), 1)
  }
  const thoughts = db.all('select text, made from thoughts where trashed=0 order by id')
  put([], 'Quick thoughts', 'Quick thoughts', thoughts.map(t => `<p><strong>${day(t.made)}</strong></p><p>${t.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n+/g, '</p><p>')}</p>`), 0)
  const seen = new Set([...db.all(`select html from pages where html like '%/pics/%' union all select html from notes where html like '%/pics/%' union all select html from learned where html like '%/pics/%'`)].flatMap(r => [...String(r.html).matchAll(/\/pics\/([\da-f]{32}\.jpg)/g)].map(m => m[1])))
  for (const f of seen) if (existsSync(join(pics, f)) && files) { mkdirSync(join(root, 'Pictures'), { recursive: true }); if (!existsSync(join(root, 'Pictures', f))) { copyFileSync(join(pics, f), join(root, 'Pictures', f)); changed++ } }
  return { files, changed }
}
