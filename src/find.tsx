import { useState } from 'react'
import { ArrowRight, Check, Loader2, Trash2 } from 'lucide-react'
import type { Counts, Level, Option, Source } from '../core/types.ts'
import { api, attempt, go, native, toast, useData, useEvent } from './api.ts'
import { Dialog, nextMonday, Out, Page, plural, Seg } from './ui.tsx'

const LEVELS: [Level, string][] = [['new', 'New to it'], ['some', 'Know the basics'], ['strong', 'Strong background']]

export function FindPage({ start: first }: { start: string }) {
  const [subject, setSubject] = useState(first), [level, setLevel] = useState<Level>('new')
  const [on] = useData(() => native.connected(), [])
  const [past, again] = useData(() => api.searches(), []), [wishes, rewish] = useData(() => api.wishes(), [])
  useEvent(e => { if (e.kind === 'search') again(); if (e.kind === 'ideas') rewish() })
  const later = () => attempt(async () => { await api.wish(subject); toast(`Saved ${subject.trim()} to Want to learn`); setSubject('') })
  const drop = (id: number, name: string) => attempt(async () => { await api.unwish(id, true); toast(`Removed ${name}`, { label: 'Undo', run: () => attempt(() => api.unwish(id, false)) }) })
  const start = () => attempt(async () => { go('search/' + await api.find(subject, level)) })
  return (
    <Page title="Find a course">
      <form className="ask" onSubmit={e => { e.preventDefault(); if (subject.trim() && on) start() }}>
        <label htmlFor="subject">What do you want to learn?</label>
        <input id="subject" autoFocus maxLength={200} placeholder="Any subject" value={subject} onChange={e => setSubject(e.target.value)} />
        <div className="row wrap"><Seg label="Your level" value={level} onChange={setLevel} options={LEVELS} /><div className="row"><button type="button" disabled={!subject.trim()} onClick={later}>Save for later</button><button className="primary" disabled={!subject.trim() || !on}>Find courses</button></div></div>
      </form>
      {on === false && <div className="notice"><p>Choose which AI looks for courses first: Claude with an API key, or a free model on this Mac.</p><button onClick={() => go('settings')}>Open Settings</button></div>}
      {!!wishes?.length && <section><h2>Want to learn</h2><div className="list">{wishes.map(w => <div className="line" key={w.id}><button onClick={() => { setSubject(w.subject); document.getElementById('subject')?.focus() }}><b>{w.subject}</b>{w.why && <small>{w.why}</small>}</button><button className="icon" aria-label={`Remove ${w.subject}`} title="Remove" onClick={() => drop(w.id, w.subject)}><Trash2 size={16} /></button></div>)}</div></section>}
      {!!past?.length && <section><h2>Past searches</h2><div className="list">{past.map(s => (
        <div className="line" key={s.id}><button onClick={() => go('search/' + s.id)}><b>{s.subject}</b><small>{s.state === 'running' ? 'Searching now' : s.state === 'failed' ? s.error : s.options ? plural(s.options, 'course') : 'No course found'}</small></button>
          <button className="icon" aria-label={`Remove ${s.subject}`} onClick={() => attempt(async () => { await api.forget(s.id); again() })}><Trash2 size={16} /></button></div>))}</div></section>}
    </Page>
  )
}

export function SearchPage({ id }: { id: number }) {
  const [s, again, error] = useData(() => api.search(id), [id])
  const [take, setTake] = useState<number | null>(null), [settings] = useData(() => api.settings(), []), slow = settings?.ai === 'local'
  useEvent(e => { if (e.kind === 'search' && e.id === id) again() })
  if (error) return <Page title="Search"><p className="quiet">{error}</p><p><button onClick={() => go('find')}>Find a course</button></p></Page>
  if (!s) return null
  const retry = (subject: string) => attempt(async () => { go('search/' + await api.find(subject, s.level)) })
  if (s.state === 'running') return (
    <Page title={s.subject}>
      <p className="quiet">{slow ? 'The free model takes several minutes.' : 'This usually takes a minute or two.'} You can leave this page.</p>
      <ol className="stages" aria-live="polite">{s.stages.slice(-9).map((x, i, l) => <li key={s.stages.length - l.length + i} className={i === l.length - 1 ? 'now' : ''}>{i === l.length - 1 ? <Loader2 size={15} className="spin" /> : <Check size={15} />}<span>{x}</span></li>)}</ol>
      <p><button onClick={() => api.stopFind(id)}>Stop</button></p>
    </Page>)
  if (s.state === 'failed') return <Page title={s.subject}><div className="notice"><p>{s.error}</p><button onClick={() => retry(s.subject)}>Search again</button></div></Page>
  const f = s.found!
  return (
    <Page title={f.subject || s.subject}>
      {f.note && <p className="lead">{f.note}</p>}
      {!!f.before.length && <section><h2>What to know first</h2><p>Tick what you have already learned. Professor sets up a course, and spends money on it, only once everything here is ticked.</p><ul className="before ticks">{f.before.map(b => <li key={b.topic}><label><input type="checkbox" checked={!s.unmet.includes(b.topic)} onChange={e => attempt(async () => { await api.know(b.topic, e.target.checked); again() })} /><span><b>{b.topic}.</b> {b.why}{b.covered && !s.unmet.includes(b.topic) && <small> You know this from {b.covered.replace(/^The book /, '')}.</small>}</span></label><button className="link" onClick={() => retry(b.topic)}>Find a course</button></li>)}</ul></section>}
      {f.options.map((o, i) => <OptionView key={i} o={o} ready={!s.unmet.length} onTake={() => setTake(i)} />)}
      {!f.options.length && <p className="lead">There was not enough good material to build a course on this.</p>}
      {!!f.nearby.length && <section><h2>Close subjects with more material</h2><div className="row wrap">{f.nearby.map(n => <button key={n} onClick={() => retry(n)}>{n}</button>)}</div></section>}
      {take !== null && <Take search={id} option={take} o={f.options[take]} onClose={() => setTake(null)} />}
    </Page>
  )
}

const COUNTS: [keyof Counts, string, string][] = [['video', 'video', 'videos'], ['reading', 'reading', 'readings'], ['homework', 'homework set', 'homework sets'], ['exam', 'exam', 'exams'], ['project', 'project', 'projects']]
const BASIS = { full: 'One full course', combined: 'Combined from several courses', assembled: 'Built from books, videos and guides' }
const has = (c: Counts) => c.answers && c.examAnswers ? 'Official answers for homework and exams' : c.answers ? 'Official answers for homework' : c.examAnswers ? 'Official answers for exams' : ''
const status = (x: Source) => [x.cost === 'signup' ? 'free account needed' : x.cost === 'paid' ? 'costs money' : '', x.state === 'blocked' ? 'could not be checked' : ''].filter(Boolean).join(', ')

function OptionView({ o, ready, onTake }: { o: Option; ready: boolean; onTake: () => void }) {
  return (
    <article className="option">
      <div className="top"><div><h2>{o.title}</h2><p className="quiet">{[o.school, o.teacher, o.year].filter(Boolean).join(', ')}</p></div><button className="primary" disabled={!ready} title={ready ? undefined : 'First learn what it expects you to know'} onClick={onTake}>Take this course<ArrowRight size={16} /></button></div>
      <p>{o.why}</p>
      <p className="tags"><span>{BASIS[o.basis]}</span>{o.level && <span>{o.level}</span>}<span>About {plural(o.weeks, 'week')}</span>{has(o.counts) && <span className="good">{has(o.counts)}</span>}</p>
      <dl className="counts">{COUNTS.filter(([k]) => o.counts[k]).map(([k, one, many]) => <div key={k}><dt>{o.counts[k] === 1 ? one : many}</dt><dd>{o.counts[k]}</dd></div>)}</dl>
      <div className="halves">
        <div><h3>Where it comes from</h3><ul>{o.sources.map(x => <li key={x.url}><Out url={x.url}>{x.title}</Out><small>{[x.publisher, x.use].filter(Boolean).join('. ')}{status(x) && <em> ({status(x)})</em>}</small></li>)}</ul></div>
        <div>{!!o.missing.length && <><h3>What is missing</h3><ul>{o.missing.map(m => <li key={m}>{m}</li>)}</ul></>}
          {!!o.books.length && <><h3>Books</h3><ul>{o.books.map(b => <li key={b.title}>{b.url ? <Out url={b.url}>{b.title}</Out> : b.title}<small>{[b.author, b.cost === 'free' ? 'Free' : 'To buy or borrow'].filter(Boolean).join('. ')}</small></li>)}</ul></>}</div>
      </div>
    </article>
  )
}

function Take({ search, option, o, onClose }: { search: number; option: number; o: Option; onClose: () => void }) {
  const [settings] = useData(() => api.settings(), [])
  const [picked, setHours] = useState(0), [weeks, setWeeks] = useState(0), [starts, setStarts] = useState(nextMonday)
  const [busy, setBusy] = useState(false), [far, setFar] = useState(0)
  const hours = picked || settings?.hours || 6
  useEvent(e => { if (e.kind === 'building' && e.search === search && e.option === option) setFar(e.weeks) })
  const build = async () => {
    setBusy(true)
    const id = await attempt(async () => { await api.setSettings({ hours }); return api.enroll(search, option, { hours, weeks, starts }) })
    setBusy(false)
    if (id) { onClose(); go('course/' + id); toast('Your syllabus is ready') }
  }
  const close = () => { if (busy) api.stopEnroll(search, option); else onClose() }
  return (
    <Dialog title={o.title} onClose={close} footer={busy ? <button onClick={close}>Stop</button> : <><button onClick={onClose}>Cancel</button><button className="primary" disabled={!starts} onClick={build}>Build my syllabus</button></>}>
      {busy ? <p className="row" aria-live="polite"><Loader2 size={17} className="spin" />{far ? `Writing the schedule, about ${plural(far, 'week')} done` : `Reading ${plural(o.materials.length, 'item')} from the course`}</p> : <>
        <label className="field">First day<input type="date" value={starts} onChange={e => setStarts(e.target.value)} /></label>
        <label className="field">Hours a week<select value={hours} onChange={e => setHours(+e.target.value)}>{[2, 3, 4, 5, 6, 8, 10, 12, 15, 20].map(h => <option key={h} value={h}>{h}</option>)}</select></label>
        <label className="field">Length<select value={weeks} onChange={e => setWeeks(+e.target.value)}><option value={0}>As long as the material needs</option>{[4, 6, 8, 10, 12, 15, 20, 26].map(w => <option key={w} value={w}>{w} weeks</option>)}</select></label></>}
    </Dialog>
  )
}
