import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { Part } from './claude.ts'
import type { Db } from './db.ts'
import { half } from './grade.ts'
import type { Group, Paper, Result, Standing, Work, WorkFile } from './types.ts'
import { strip } from './util.ts'

export interface Tools { pdf(path: string): Promise<{ text: string; pages: number }>; photo(bytes: Uint8Array, ext: string): Promise<Uint8Array>; words(path: string): Promise<string> }
const TEXT = ['.txt', '.md', '.csv', '.py', '.js', '.ts', '.java', '.c', '.cpp', '.r', '.sql', '.html', '.tex', '.json', '.ipynb'], DOC = ['.doc', '.docx', '.rtf', '.odt', '.pages'], MEDIA = ['.mp3', '.m4a', '.wav', '.mov', '.mp4', '.m4v']
const BIG = 60_000_000, LONG = 40, MAX = 200_000
export const plain = (html: string) => strip(html.replace(/<(span|div)[^>]*\bdata-latex="([^"]*)"[^>]*>(?:<\/\1>)?/g, ' \\($2\\) ').replace(/<\/(p|li|h\d|blockquote|pre)>|<br\s*\/?>/gi, '\ue000')).replace(/\s*\ue000\s*/g, '\n').trim()

export class Works {
  constructor(private db: Db, readonly dir: string, private now: () => number, private tools: Tools) { mkdirSync(dir, { recursive: true, mode: 0o700 }) }
  get(itemId: number): Work | null {
    const r = this.db.get('select * from works where item_id=?', itemId)
    return r ? { state: r.state, html: r.html, files: JSON.parse(r.files), began: r.began, minutes: r.minutes, sent: r.sent, result: r.result ? JSON.parse(r.result) : null, points: r.points, outOf: r.out_of, error: r.error } : null
  }
  private open(itemId: number): Work {
    if (!this.db.get('select 1 x from items where id=?', itemId)) throw new Error('That lesson no longer exists.')
    this.db.run('insert or ignore into works(item_id) values(?)', itemId)
    const w = this.get(itemId)!
    if (w.state !== 'draft') throw new Error('This work is already turned in.')
    return w
  }
  begin(itemId: number, minutes: number) { const w = this.open(itemId); if (!w.began) this.db.run('update works set began=?, minutes=? where item_id=?', this.now(), Math.min(1440, Math.max(0, Math.round(minutes) || 0)), itemId) }
  save(itemId: number, html: string) { this.open(itemId); this.db.run('update works set html=? where item_id=?', html, itemId) }
  async add(itemId: number, name: string, bytes: Uint8Array): Promise<WorkFile> {
    this.open(itemId)
    const ext = extname(name).toLowerCase(), type: WorkFile['type'] = ext === '.jpg' ? 'photo' : ext === '.pdf' ? 'pdf' : TEXT.includes(ext) || DOC.includes(ext) ? 'text' : MEDIA.includes(ext) ? 'media' : 'other'
    if (type === 'other') throw new Error(`Professor cannot keep ${ext || 'this kind of'} files. Use photos, PDFs, documents, code or recordings.`)
    if (!bytes.length) throw new Error('That file is empty.')
    if (bytes.length > BIG && type !== 'media' || bytes.length > BIG * 10) throw new Error('That file is too large.')
    const file = createHash('sha256').update(bytes).digest('hex').slice(0, 32) + ext, at = join(this.dir, file)
    if (!existsSync(at)) writeFileSync(at, bytes, { mode: 0o600 })
    const f: WorkFile = { file, name: name.slice(0, 200), type }, w = this.open(itemId)
    if (!w.files.some(x => x.file === file)) this.files(itemId, [...w.files, f])
    return f
  }
  private files(itemId: number, l: WorkFile[]) { this.db.run('update works set files=? where item_id=?', JSON.stringify(l), itemId) }
  remove(itemId: number, file: string) { const w = this.open(itemId); this.files(itemId, w.files.filter(f => f.file !== file)) }
  turnIn(itemId: number) {
    const w = this.open(itemId)
    if (!plain(w.html) && !w.files.length) throw new Error('There is nothing to turn in yet. Write your answers or add a photo of them.')
    this.db.tx(() => { this.db.run(`update works set state='in', sent=?, error='' where item_id=?`, this.now(), itemId); this.db.run('update items set done=? where id=? and done=0', this.now(), itemId) })
  }
  reopen(itemId: number) { this.db.tx(() => { this.db.run(`update works set state='draft', sent=0, began=0, minutes=0, result=null, points=null, out_of=null, error='' where item_id=?`, itemId); this.db.run('update items set done=0 where id=?', itemId) }) }
  suggest(itemId: number, r: Result) { this.db.run(`update works set result=?, error='' where item_id=? and state='in'`, JSON.stringify(r), itemId) }
  failed(itemId: number, why: string) { this.db.run('update works set error=? where item_id=?', why, itemId) }
  confirm(itemId: number, points: number[]) {
    const w = this.get(itemId)
    if (!w?.result || w.state === 'draft') throw new Error('There is no suggested grade to confirm.')
    const rows = w.result.rows.map((r, i) => ({ ...r, points: Math.min(r.outOf, Math.max(0, half(Number.isFinite(points[i]) ? points[i] : r.points))) })), sum = (k: 'points' | 'outOf') => rows.reduce((n, r) => n + r[k], 0)
    this.db.run(`update works set state='graded', result=?, points=?, out_of=? where item_id=?`, JSON.stringify({ ...w.result, rows }), sum('points'), sum('outOf'), itemId)
  }
  score(itemId: number, points: number, outOf: number) {
    const w = this.get(itemId)
    if (!w || w.state === 'draft') throw new Error('Turn in the work first.')
    if (!(outOf > 0) || !(points >= 0) || points > outOf) throw new Error('Enter the points you earned out of the points possible.')
    this.db.run(`update works set state='graded', result=null, points=?, out_of=? where item_id=?`, points, outOf, itemId)
  }
  waiting(): { itemId: number; title: string; course: string; state: 'in' | 'running' }[] {
    return this.db.all(`select w.item_id, i.title, c.title course, w.state from works w join items i on i.id=w.item_id join courses c on c.id=i.course_id where c.trashed=0 and (w.state='in' or w.state='draft' and w.began>0) order by w.sent`).map(r => ({ itemId: r.item_id, title: r.title, course: r.course, state: r.state === 'in' ? 'in' : 'running' }))
  }
  standing(courseId: number, groups: Group[]): Standing {
    const rows = this.db.all(`select i.id, i.grp, w.points, w.out_of from items i left join works w on w.item_id=i.id and w.state='graded' where i.course_id=? and i.grp<>''`, courseId)
    const parts = groups.map(g => { const l = rows.filter(r => r.grp === g.name), done = l.filter(r => r.out_of > 0); return { ...g, graded: done.length, total: l.length, score: done.length ? 100 * done.reduce((n, r) => n + r.points / r.out_of, 0) / done.length : null } })
    const live = parts.filter(p => p.score !== null), sum = live.reduce((n, p) => n + p.percent, 0)
    return { groups: parts, score: sum ? live.reduce((n, p) => n + p.score! * p.percent, 0) / sum : null }
  }
  scores(courseId: number): Record<number, { state: Work['state']; percent: number | null }> { return Object.fromEntries(this.db.all('select w.item_id, w.state, w.points, w.out_of from works w join items i on i.id=w.item_id where i.course_id=?', courseId).map(r => [r.item_id, { state: r.state, percent: r.state === 'graded' && r.out_of > 0 ? Math.round(100 * r.points / r.out_of) : null }])) }
  paper(itemId: number): Paper | null { const r = this.db.get('select body from papers where item_id=?', itemId); return r ? JSON.parse(r.body) : null }
  savePaper(itemId: number, p: Paper) { this.db.run('insert or replace into papers(item_id, body, at) values(?,?,?)', itemId, JSON.stringify(p), this.now()) }

  async part(path: string, title: string, short = MAX): Promise<Part | null> {
    const r = await this.tools.pdf(path).catch(() => ({ text: '', pages: 0 })), thin = r.text.length < r.pages * 60
    if (r.pages > LONG) return thin ? null : { kind: 'text', title, text: r.text.slice(0, short) }
    const data = readFileSync(path)
    return data.length > 18_000_000 ? thin ? null : { kind: 'text', title, text: r.text.slice(0, short) } : { kind: 'pdf', title, data: data.toString('base64'), text: thin ? '' : r.text.slice(0, short) }
  }
  async handed(w: Work): Promise<{ parts: Part[]; notes: string[] }> {
    const parts: Part[] = [], notes: string[] = [], typed = plain(w.html)
    if (typed) parts.push({ kind: 'text', title: 'Typed answers', text: typed })
    for (const [i, f] of w.files.entries()) {
      const at = join(this.dir, f.file), miss = () => { notes.push(`The learner also turned in ${JSON.stringify(f.name)}, which cannot be read here.`) }
      try {
        if (f.type === 'photo') parts.push({ kind: 'image', title: `Photo ${i + 1}`, data: readFileSync(at).toString('base64'), media: 'image/jpeg' })
        else if (f.type === 'pdf') { const p = await this.part(at, f.name); if (p) parts.push(p); else miss() }
        else if (f.type === 'text') parts.push({ kind: 'text', title: f.name, text: (DOC.includes(extname(f.file)) ? await this.tools.words(at) : readFileSync(at, 'utf8')).slice(0, MAX) })
        else miss()
      } catch { miss() }
    }
    return { parts, notes }
  }
}
