import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, FileText, Layers, Loader2, Paperclip, X } from 'lucide-react'
import type { Lesson, Verdict, WorkFile } from '../core/types.ts'
import { api, attempt, go, native, pending, toast, useData } from './api.ts'
import type { Draft } from './cards.tsx'
import { RichText } from './editor.tsx'
import { rich } from '../core/rich.ts'
import { Html } from './html.tsx'
import { Dialog, plural } from './ui.tsx'

const IMAGE = /\.(jpe?g|png|heic|heif|webp|gif|tiff?)$/i
async function photo(f: File): Promise<Uint8Array> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }) } catch {
    const ext = f.name.match(/\.\w+$/)?.[0].toLowerCase() ?? ''
    bmp = await createImageBitmap(new Blob([new Uint8Array(await api.toJpeg(new Uint8Array(await f.arrayBuffer()), ext))], { type: 'image/jpeg' }), { imageOrientation: 'from-image' })
  }
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k)), x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close()
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer())
}
const score = (n: number) => String(+n.toFixed(1))
export const percent = (a: number, b: number) => b ? Math.round(100 * a / b) : 0
const WORD: Record<Verdict, string> = { full: 'Right', part: 'Partly right', none: 'Not right', blank: 'Left blank' }

export function WorkPanel({ l, onShow, onCard, again }: { l: Lesson; onShow: (f: WorkFile) => void; onCard: (d: Draft) => void; again: () => void }) {
  const [on] = useData(() => native.connected(), []), w = l.work, state = w?.state ?? 'draft'
  if (l.item.made && !l.paper) return <div className="fill work"><p className="quiet">The assignment has to be written before you can work on it.</p></div>
  if (state === 'draft') return <Doing l={l} on={!!on} onShow={onShow} again={again} />
  return <Handed key={state + !!w!.result} l={l} on={!!on} onShow={onShow} onCard={onCard} />
}

function Files({ list, onShow, onDrop }: { list: WorkFile[]; onShow: (f: WorkFile) => void; onDrop?: (f: WorkFile) => void }) {
  if (!list.length) return null
  return <ul className="pieces">{list.map(f => <li key={f.file}><button aria-label={`Open ${f.name}`} title={f.name} onClick={() => f.type === 'photo' || f.type === 'pdf' ? onShow(f) : native.openWork(f.file)}>{f.type === 'photo' ? <img src={'/work/' + f.file} alt="" /> : <><FileText size={20} /><small className="clip">{f.name}</small></>}</button>{onDrop && <button className="off" aria-label={`Remove ${f.name}`} title="Remove" onClick={() => onDrop(f)}><X size={13} /></button>}</li>)}</ul>
}

function Doing({ l, on, onShow, again }: { l: Lesson; on: boolean; onShow: (f: WorkFile) => void; again: () => void }) {
  const id = l.item.id, [start] = useState(l.work?.html ?? ''), next = useRef(start), saved = useRef(start), timer = useRef(0), pick = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(0), [over, setOver] = useState(false), [ask, setAsk] = useState(false)
  const flush = useCallback(async () => { clearTimeout(timer.current); const v = next.current; if (v === saved.current) return true; const was = saved.current; saved.current = v; const ok = await attempt(async () => { await api.saveWork(id, v); return true }); if (!ok) saved.current = was; return !!ok }, [id])
  useEffect(() => { pending.add(flush); const f = () => { flush() }; addEventListener('beforeunload', f); addEventListener('blur', f); return () => { pending.delete(flush); removeEventListener('beforeunload', f); removeEventListener('blur', f); flush() } }, [flush])
  const add = async (list: File[]) => { if (!list.length) return; setBusy(n => n + list.length); for (const f of list) { await attempt(async () => { const image = f.type.startsWith('image/') || IMAGE.test(f.name); await api.addFile(id, image ? f.name.replace(/\.\w+$/, '') + '.jpg' : f.name, image ? await photo(f) : new Uint8Array(await f.arrayBuffer())) }); setBusy(n => n - 1) } again() }
  const send = async () => { setAsk(false); if (await flush()) await attempt(async () => { await api.turnIn(id, on) }) }
  const paper = l.item.kind === 'project' || l.item.kind === 'practice'
  return (
    <div className={'fill work' + (over ? ' drop' : '')} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) } }} onPasteCapture={e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); e.stopPropagation(); add(f) } }}>
      <RichText html={start} label="Your answers" placeholder={paper ? 'Write here, or add photos and files' : 'Type your answers here, or work on paper and add photos'} onChange={h => { next.current = h; clearTimeout(timer.current); timer.current = window.setTimeout(flush, 500) }} />
      <div className="tray">
        <Files list={l.work?.files ?? []} onShow={onShow} onDrop={f => attempt(async () => { await api.dropFile(id, f.file); again() })} />
        <div className="row"><button onClick={() => pick.current?.click()}><Paperclip size={15} />Add photos or files</button>{busy > 0 && <Loader2 size={16} className="spin" />}<span className="grow" /><button className="primary" disabled={busy > 0} onClick={() => setAsk(true)}>Turn in</button></div>
        <input ref={pick} type="file" multiple hidden aria-label="Photos or files" onChange={e => { add([...e.target.files ?? []]); e.target.value = '' }} />
      </div>
      {ask && <Dialog title="Turn in your work?" onClose={() => setAsk(false)} footer={<><button onClick={() => setAsk(false)}>Keep working</button><button className="primary" onClick={send}>Turn in</button></>}><p>{l.held || l.inside ? 'The answers open after this, so finish first.' : 'You can still start it over later.'} {on ? 'Professor then compares your work with them and suggests a grade, which counts only if you confirm it.' : 'You can then compare your work with them and give it a score.'}</p></Dialog>}
    </div>
  )
}

function Handed({ l, on, onShow, onCard }: { l: Lesson; on: boolean; onShow: (f: WorkFile) => void; onCard: (d: Draft) => void }) {
  const w = l.work!, id = l.item.id, r = w.result, [pts, setPts] = useState<number[]>(() => r?.rows.map(x => x.points) ?? []), [edit, setEdit] = useState(w.state === 'in'), [again, setAgain] = useState(false)
  const all = r?.rows.reduce((n, x) => n + x.outOf, 0) ?? 0, mine = pts.reduce((n, x) => n + (x || 0), 0)
  const suggest = () => attempt(() => api.suggest(id)), graded = w.state === 'graded'
  return (
    <div className="fill work marked">
      {graded && !edit && <div className="score"><b>{percent(w.points!, w.outOf!)}%</b><span>{score(w.points!)} of {score(w.outOf!)} points</span></div>}
      {l.busy === 'grading' ? <div className="row" aria-live="polite"><Loader2 size={17} className="spin" /><span className="grow">Comparing your work with the {l.paper || !l.keys.length && !l.inside ? '' : 'official '}answers</span><button onClick={() => api.stopWork(id)}>Stop</button></div> : r ? <>
        {edit && <div className="score"><b>{percent(mine, all)}%</b><span>{graded ? 'New grade' : 'Suggested'}, {score(mine)} of {score(all)} points. Change any score you disagree with.</span></div>}
        {r.keyed !== 'official' && <p className="aim">{r.keyed === 'written' ? 'AI wrote both this assignment and its answers, so check anything that looks wrong.' : 'No official answers could be used, so AI worked them out itself. Check anything that looks wrong.'}</p>}
        {r.summary && <Html html={rich(r.summary)} />}
        {r.unread && <p className="aim"><b>Could not be read</b> {r.unread}</p>}
        <ol className="rows">{r.rows.map((x, i) => <li key={i} className={x.verdict}>
          <header><b>{x.label || i + 1}</b><span>{WORD[x.verdict]}</span>{edit ? <label><input type="number" aria-label={`Points for ${x.label || i + 1}`} min={0} max={x.outOf} step={0.5} value={Number.isNaN(pts[i]) ? '' : pts[i]} onChange={e => setPts(pts.map((p, k) => k === i ? e.target.value === '' ? NaN : Math.min(x.outOf, Math.max(0, +e.target.value)) : p))} /> of {score(x.outOf)}</label> : <span className="pts">{score(x.points)} of {score(x.outOf)}</span>}</header>
          <Html html={rich(x.question)} />
          <dl>{x.yours && <><dt>You</dt><dd><Html html={rich(x.yours)} /></dd></>}{x.official && <><dt>{r.keyed === 'written' ? 'Answer' : 'Official'}</dt><dd><Html html={rich(x.official)} /></dd></>}{x.why && <><dt>Why</dt><dd><Html html={rich(x.why)} /></dd></>}</dl>
          {x.verdict !== 'full' && <button onClick={() => onCard({ kind: 'ask', front: rich(x.question), back: rich(x.official || x.why), quote: `${l.item.title}, ${x.label || i + 1}`, spot: '0/', courseId: l.courseId, itemId: id })}><Layers size={14} />Make a card</button>}</li>)}</ol>
        {!!l.lessons.length && <div className="back"><b>Worth going back to</b>{l.lessons.map(x => <button key={x.id} className="link" onClick={() => go('study/' + x.id)}>{x.title}</button>)}</div>}
        <div className="row wrap">{edit ? <><button className="primary" disabled={pts.some(Number.isNaN)} onClick={() => attempt(async () => { await api.confirm(id, pts); setEdit(false); toast('Grade confirmed') })}>Confirm {percent(mine, all)}%</button>{graded && <button onClick={() => { setPts(r.rows.map(x => x.points)); setEdit(false) }}>Cancel</button>}</> : <button onClick={() => setEdit(true)}>Change the grade</button>}<button onClick={() => setAgain(true)}>Do it again</button></div>
      </> : <>
        {w.error && !graded && <p className="aim">{w.error}</p>}
        {(!graded || edit) && <>
          {on && !graded && <div className="row"><button className="primary" onClick={suggest}>{w.error ? 'Try again' : 'Suggest a grade'}</button></div>}
          <Self id={id} onDone={() => setEdit(false)} points={w.points} outOf={w.outOf} first={!on || graded} /></>}
        <div className="row wrap">{graded && !edit && <button onClick={() => setEdit(true)}>Change the grade</button>}<button onClick={() => setAgain(true)}>Do it again</button></div></>}
      <details><summary><ChevronRight size={16} />What you turned in</summary>{w.html && <Html html={w.html} />}<Files list={w.files} onShow={onShow} /></details>
      {again && <Dialog title="Do this again?" onClose={() => setAgain(false)} footer={<><button onClick={() => setAgain(false)}>Cancel</button><button className="primary" onClick={() => attempt(async () => { await api.reopen(id); setAgain(false) })}>Do it again</button></>}><p>Your answers stay so you can change them. {graded ? 'The confirmed grade is cleared' : 'Any suggested grade is cleared'}, and the answers close until you turn it in again.</p></Dialog>}
    </div>
  )
}

function Self({ id, onDone, points, outOf, first }: { id: number; onDone: () => void; points: number | null; outOf: number | null; first: boolean }) {
  const [a, setA] = useState(points === null ? '' : String(points)), [b, setB] = useState(String(outOf ?? 100))
  return <form className="self" onSubmit={e => { e.preventDefault(); attempt(async () => { await api.score(id, a === '' ? NaN : +a, +b); onDone(); toast('Grade saved') }) }}><p>{first ? 'Compare your work with the answers, then give it a score.' : 'Or give it a score yourself.'}</p><div className="row"><input type="number" aria-label="Points earned" min={0} step={0.5} value={a} onChange={e => setA(e.target.value)} />of<input type="number" aria-label="Points possible" min={1} step={0.5} value={b} onChange={e => setB(e.target.value)} /><button className={first ? 'primary' : ''} disabled={a === ''}>Save score</button></div></form>
}

export function PaperView({ l, answers }: { l: Lesson; answers: boolean }) {
  const p = l.paper!, all = p.questions.reduce((n, q) => n + q.points, 0)
  return (
    <section className="viewer" aria-label={l.item.title}><div className="viewbar"><span className="grow clip">{answers ? 'Answers, written by AI' : 'Written by AI, because no real assignment exists'}</span><span className="quiet">{all} points</span></div>
      <div className="pages"><article className="sheetlike"><h2>{l.item.title}</h2>{p.intro && !answers && <Html html={rich(p.intro)} />}<ol>{p.questions.map((q, i) => <li key={i}><Html html={rich(q.text)} />{answers && <Html className="solved" html={rich(q.answer)} />}<small>{[plural(q.points, 'point'), answers && q.from ? `from ${q.from}` : ''].filter(Boolean).join(', ')}</small></li>)}</ol></article></div></section>
  )
}
export function Unwritten({ l }: { l: Lesson }) {
  const [on] = useData(() => native.connected(), [])
  return <div className="blank"><h2>No real assignment exists for this one</h2><p>Professor can write it from what you studied, along with answers that stay shut until you turn it in. This is the only kind of material in Professor that AI makes.</p>{l.busy === 'writing' ? <p className="row" aria-live="polite"><Loader2 size={17} className="spin" />Writing the assignment<button onClick={() => api.stopWork(l.item.id)}>Stop</button></p> : <button className="primary" disabled={!on} onClick={() => attempt(() => api.write(l.item.id))}>Write this assignment</button>}{on === false && <p className="quiet">Choose an AI in Settings first.</p>}</div>
}
export function Cover({ l }: { l: Lesson }) {
  const [min, setMin] = useState(l.item.minutes), id = l.item.id, first = l.paper?.intro
  return (
    <div className="blank cover"><h2>{l.item.title}</h2><p>The exam stays shut until you start. Your notes and cards close while you take it.{l.inside && ' The answers are in the same file, so stop before you reach them.'}</p>{first && <Html html={rich(first)} />}
      <label className="row">Time allowed<input type="number" min={5} max={1440} value={min} onChange={e => setMin(+e.target.value)} />minutes</label>
      <div className="row"><button className="primary" disabled={!(min > 0)} onClick={() => attempt(() => api.begin(id, min))}>Start the clock</button><button onClick={() => attempt(() => api.begin(id, 0))}>Take it without a clock</button></div></div>
  )
}
export function Timer({ began, minutes }: { began: number; minutes: number }) {
  const [now, setNow] = useState(Date.now), end = began + minutes * 60000, told = useRef(Date.now() > end)
  useEffect(() => { const t = setInterval(() => { setNow(Date.now()); if (!told.current && Date.now() > end) { told.current = true; toast('Time is up. Turn in what you have, or finish it first.') } }, 1000); return () => clearInterval(t) }, [end])
  const s = Math.max(0, Math.round(Math.abs(end - now) / 1000)), text = `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return <span className={'clock' + (now > end ? ' late' : '')} role="timer">{now > end ? `${text} over` : text}</span>
}
