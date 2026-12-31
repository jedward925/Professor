import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Clapperboard, CornerDownRight, KeyRound, LoaderCircle, NotebookPen, X } from 'lucide-react'
import { SHELVES } from '../core/shelves.ts'
import type { Course, CourseCard, Extra, Item, Material } from '../core/types.ts'
import { api, attempt, go, native, toast, useData, useEvent } from './api.ts'
import { Next } from './ideas.tsx'
import { date, Dialog, isoOf, KindIcon, kindName, nextMonday, Out, Page, plural, time } from './ui.tsx'

export function CoursesPage() {
  const [list, again] = useData(() => api.courses(), [])
  useEvent(e => { if (e.kind === 'courses') again() })
  if (!list) return null
  return (
    <Page title="Courses" side={<button className="primary" onClick={() => go('find')}>Find a course</button>}>
      {list.length ? <>{!!list.some(c => !c.finished) && <CourseList list={list.filter(c => !c.finished)} />}{list.some(c => c.finished) && <section><h2>Finished</h2><CourseList list={list.filter(c => c.finished)} /></section>}</>
        : <p className="lead">You are not taking any courses yet.</p>}
    </Page>
  )
}
function CourseList({ list }: { list: CourseCard[] }) {
  return (
      <div className="list">{list.map(c => (
        <div className="line" key={c.id}><button onClick={() => go('course/' + c.id)}><b>{c.title}</b><small>{c.school}</small></button>
          {c.finished ? <small>{[`Finished ${date(c.finished)}`, c.score === null ? '' : `${Math.round(c.score)}%`, c.cards ? plural(c.cards, 'card') : ''].filter(Boolean).join(', ')}</small> : <span className="far"><progress value={c.done} max={c.total} aria-label={`${c.done} of ${c.total} done`} /><small>{c.week ? `Week ${c.week} of ${c.weeks}` : 'Not started'}</small></span>}</div>))}</div>
  )
}

export function CoursePage({ id }: { id: number }) {
  const [c, again, error] = useData(() => api.course(id), [id])
  const [move, setMove] = useState(false), [drop, setDrop] = useState(false), [more, setMore] = useState(false), was = useRef(false)
  useEffect(() => { if (!c) return; const got = Object.keys(c.extras).length; if (was.current && !c.extra.busy && !c.extra.error && got) toast(`${plural(got, 'week')} ${got === 1 ? 'has' : 'have'} supplements. Open a week in the schedule to see them.`); was.current = c.extra.busy }, [c?.extra.busy])
  useEffect(() => { if (c?.finished) document.querySelector('main')?.scrollTo(0, 0) }, [c?.finished])
  useEvent(e => { if (e.kind === 'courses') again() })
  if (error) return <Page title="Course"><p className="quiet">{error}</p></Page>
  if (!c) return null
  const today = isoOf(new Date()), items = c.weeks.flatMap(w => w.items), done = items.filter(i => i.done).length
  const last = items.reduce((d, i) => i.due > d ? i.due : d, c.weeks.at(-1)!.starts)
  const now = c.weeks.find(w => w.items.some(i => !i.done))?.n ?? 0
  const quit = () => attempt(async () => { await api.drop(id, true); go('courses'); toast(`Left ${c.title}`, { label: 'Undo', run: () => attempt(async () => { await api.drop(id, false); go('course/' + id) }) }) })
  return (
    <Page title={c.title} side={<div className="row"><button onClick={() => go(`notebook/${id}/${now || c.weeks[0].n}`)}><NotebookPen size={15} />Notebook</button><button disabled={c.extra.busy} onClick={() => setMore(true)}><Clapperboard size={15} />Supplements</button>{done < items.length && <button onClick={() => setMove(true)}>Shift my schedule</button>}<button onClick={() => setDrop(true)}>Leave course</button></div>}>
      <div className="row wrap"><p className="quiet">{[c.info.option.school, c.info.option.teacher, c.info.option.year].filter(Boolean).join(', ')}</p><label className="row quiet">Subject<select value={c.shelf} onChange={e => attempt(async () => { await api.shelveCourse(id, e.target.value); again() })}>{!c.shelf && <option value="">Not sorted yet</option>}{SHELVES.map(s => <option key={s}>{s}</option>)}</select></label></div>
      {c.extra.busy ? <div className="row" role="status"><LoaderCircle size={16} className="spin" /><span className="clip">Finding supplements. {c.extra.stage}</span><button onClick={() => api.stopSupplement(id)}>Stop</button></div> : c.extra.error && <p className="quiet" role="status">Supplements: {c.extra.error}</p>}
      {c.finished && <><div className="notice"><p><b>You finished this course on {date(c.finished)}.</b> {c.standing.score === null ? '' : `Your grade is ${Math.round(c.standing.score)}%. `}{[c.rough ? plural(c.rough, 'lesson') + ' with notes' : '', c.cards ? plural(c.cards, 'card') : ''].filter(Boolean).join(' and ')}{c.rough || c.cards ? ' stay here with it.' : ''}</p></div><Next of={'course:' + id} title="Where to go next" button="Suggest courses and books" /></>}
      <div className="facts">
        <div><b>{done} of {items.length}</b><span>done</span><progress value={done} max={items.length} aria-label="Progress" /></div>
        <div><b>{plural(c.weeks.length, 'week')}</b><span>{date(c.weeks[0].starts)} to {date(last)}, {c.hours} hours a week</span></div>
        <div><b>{c.share.percent}% real material</b><span>{c.share.made ? `${plural(c.share.made, 'assignment')} written by AI, where no real one exists` : 'Nothing written by AI'}</span></div>
      </div>
      {c.note && <p>{c.note}</p>}
      {!!c.groups.length && <section><h2>{c.standing.score === null ? 'How your grade is made up' : `Your grade so far: ${Math.round(c.standing.score)}%`}</h2><table><thead><tr><th scope="col">Part</th><th scope="col">Weight</th><th scope="col">Graded</th><th scope="col">Score</th></tr></thead><tbody>{c.standing.groups.map(g => <tr key={g.name}><th scope="row">{g.name}</th><td>{g.percent}%</td><td>{g.graded} of {g.total}</td><td>{g.score === null ? '' : `${Math.round(g.score)}%`}</td></tr>)}</tbody></table><small className="quiet">{c.weighed === 'published' ? 'Based on the weights the course published.' : 'The course did not publish weights, so AI suggested these.'}</small></section>}
      {!!c.info.before.length && now <= 1 && <section><h2>What to know first</h2><ul className="before">{c.info.before.map(b => <li key={b.topic}><b>{b.topic}.</b> {b.why} <button className="link" onClick={() => attempt(async () => { go('search/' + await api.find(b.topic, 'new')) })}>Find a course</button></li>)}</ul></section>}
      <section className="weeks"><h2>Schedule</h2>{c.weeks.map(w => <WeekView key={w.n} c={c} w={w} open={w.n === now} late={w.items.some(i => !i.done && i.due < today)} again={again} />)}</section>
      <Sources c={c} />
      {!c.finished && <Next of={'course:' + id} title="Beyond this course" button="Suggest courses and books" />}
      {more && <Supplements c={c} onClose={() => setMore(false)} />}
      {move && <Move c={c} onClose={() => setMove(false)} again={again} />}
      {drop && <Dialog title="Leave this course?" onClose={() => setDrop(false)} footer={<><button onClick={() => setDrop(false)}>Cancel</button><button className="danger" onClick={quit}>Leave course</button></>}><p>{c.title} and your progress in it will be taken off your list.</p></Dialog>}
    </Page>
  )
}

const standing = (s?: Course['scores'][number]) => s?.state === 'graded' ? `${s.percent}%` : s?.state === 'in' ? 'Turned in' : undefined

function WeekView({ c, w, open, late, again }: { c: Course; w: Course['weeks'][number]; open: boolean; late: boolean; again: () => void }) {
  const left = w.items.filter(i => !i.done).length, ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if (open && ref.current) ref.current.open = true }, [open])
  return (
    <details ref={ref}>
      <summary><ChevronRight size={17} /><span className="n">Week {w.n}</span><b>{w.title}</b><small>{left ? `${late ? 'Was due' : 'Due'} ${date(w.items.find(i => !i.done)!.due)}` : w.items.length ? 'Done' : 'Nothing this week'}</small></summary>
      {w.aim && <p className="quiet">{w.aim}</p>}
      <ul className="items">{w.items.map(i => <Row key={i.id} item={i} mark={standing(c.scores[i.id])} weeks={c.weeks} mats={i.refs.map(r => c.materials[r]).filter(Boolean)} keys={i.keys.map(r => c.materials[r]).filter(Boolean)} again={again} />)}</ul>
      {!!c.extras[w.n] && <Extras list={c.extras[w.n]} />}
    </details>
  )
}

function Extras({ list }: { list: Extra[] }) {
  const drop = (x: Extra) => attempt(async () => { await api.dropExtra(x.id, true); toast(`Removed ${x.title}`, { label: 'Undo', run: () => attempt(() => api.dropExtra(x.id, false)) }) })
  return <div className="extras"><h3>Supplements</h3><ul>{list.map(x => <li key={x.id}><KindIcon kind={x.kind} /><div><button className="link" onClick={() => go('study/' + x.id)}>{x.title}</button><small>{[x.by, x.minutes ? time(x.minutes) : '', x.done ? 'Done' : ''].filter(Boolean).join(', ')}</small>{x.why && <p>{x.why}</p>}</div><button className="icon" aria-label={`Remove ${x.title}`} title="Remove" onClick={() => drop(x)}><X size={15} /></button></li>)}</ul></div>
}

function Supplements({ c, onClose }: { c: Course; onClose: () => void }) {
  const [ai] = useData(() => native.ai(), []), { bare } = c.extra, some = Object.keys(c.extras).length > 0
  if (!ai) return null
  const find = () => attempt(async () => { await api.supplement(c.id); onClose() })
  return (
    <Dialog title="Supplements" onClose={onClose} footer={bare.length ? <><button onClick={onClose}>Cancel</button><button className="primary" disabled={!ai.ready} onClick={find}>{some ? 'Look again' : 'Find supplements'}</button></> : <button onClick={onClose}>Close</button>}>
      {bare.length ? <><p>{some ? `${bare.length === 1 ? 'Week' : 'Weeks'} ${new Intl.ListFormat('en').format(bare.map(String))} ${bare.length === 1 ? 'has' : 'have'} no supplements. Professor can search again for ${bare.length === 1 ? 'that week' : 'those weeks'}.` : 'Professor searches for real videos and articles that tell the story behind each week: who worked it out, what went wrong, and how it finally made sense.'}</p>
        <p>They are optional and do not count toward your hours, progress or grade.</p>
        {!ai.ready ? <p className="quiet">Connect an AI in Settings first.</p> : ai.use === 'claude' ? <p className="quiet">{some ? 'With Claude this is expected to cost up to 75 cents, and less for fewer weeks.' : 'With Claude this is expected to cost 20 to 75 cents for the whole course.'}</p> : !ai.search && <p className="quiet">The free model searches only course catalogs, so it will find few supplements unless you add a search key in Settings.</p>}</>
        : <p>Every week has supplements. Open a week in the schedule to see them. When you remove one, the next best takes its place if there is one.</p>}
    </Dialog>
  )
}

function Row({ item: i, weeks, mats, keys = [], mark, again }: { weeks: Course['weeks']; item: Item; mark?: string; mats: Pick<Material, 'title' | 'url'>[]; keys?: Material[]; again: () => void }) {
  const check = (on: boolean) => attempt(async () => { await api.check(i.id, on); again() })
  const [move, setMove] = useState(false)
  const inside = keys.some(k => mats.some(m => m.url === k.url)), apart = keys.filter(k => !mats.some(m => m.url === k.url))
  return (
    <li className={i.done ? 'done' : ''}>
      <input type="checkbox" checked={!!i.done} aria-label={`${i.title} is done`} onChange={e => check(e.target.checked)} />
      <KindIcon kind={i.kind} />
      <div>
        <span className="t"><button className="link" onClick={() => go('study/' + i.id)}>{i.title}</button>{mark && <span className="mark">{mark}</span>}</span>
        <small>{[kindName(i.kind), time(i.minutes), i.group.toLowerCase().startsWith(kindName(i.kind).toLowerCase()) ? '' : i.group].filter(Boolean).join(', ')}</small>
        {mats.length > 1 && <ul className="parts">{mats.map((m, n) => <li key={m.url}><button className="link" onClick={() => go(`study/${i.id}/${n}`)}>{m.title}</button></li>)}</ul>}
        {i.made && <small className="made">No real one exists, so AI writes this one</small>}
        {!!apart.length && (i.done ? <small className="key"><KeyRound size={13} />{apart.map((k, n) => <button key={k.id} className="link" onClick={() => go(`study/${i.id}/${mats.length + n}`)}>{apart.length > 1 ? `Official answers ${n + 1}` : 'Official answers'}</button>)}</small> : <small className="key"><KeyRound size={13} />Official answers open when you finish</small>)}
        {inside && !i.done && <small className="key"><KeyRound size={13} />The answers are in the same file, so stop before you reach them</small>}
      </div>
      {!i.done && weeks.length > 1 ? <button className="icon" aria-label={`Move ${i.title} to another week`} title="Move to another week" onClick={() => setMove(true)}><CornerDownRight size={15} /></button> : <span />}
      {move && <MoveOne item={i} weeks={weeks} onClose={() => setMove(false)} again={again} />}
    </li>
  )
}

function MoveOne({ item, weeks, onClose, again }: { item: Item; weeks: Course['weeks']; onClose: () => void; again: () => void }) {
  const [to, setTo] = useState(() => (weeks.find(w => w.n > item.week) ?? weeks.findLast(w => w.n < item.week))!.n)
  const move = (n: number) => attempt(async () => { const was = item.week; await api.moveItem(item.id, n); onClose(); again(); toast(`Moved to week ${n}`, { label: 'Undo', run: () => attempt(async () => { await api.moveItem(item.id, was); again() }) }) })
  return (
    <Dialog title={`Move ${item.title}`} onClose={onClose} footer={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => move(to)}>Move</button></>}>
      <label className="field">Week<select value={to} onChange={e => setTo(+e.target.value)}>{weeks.filter(w => w.n !== item.week).map(w => <option key={w.n} value={w.n}>Week {w.n}, {date(w.starts)}: {w.title}</option>)}</select></label>
    </Dialog>
  )
}

function Move({ c, onClose, again }: { c: Course; onClose: () => void; again: () => void }) {
  const first = c.weeks.find(w => w.items.some(i => !i.done))!, [to, setTo] = useState(nextMonday)
  return (
    <Dialog title="Shift my schedule" onClose={onClose} footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={!to} onClick={() => attempt(async () => { await api.move(c.id, to); onClose(); again(); toast('Schedule shifted') })}>Shift</button></>}>
      <p>Week {first.n}, {first.title}, is the first week you have not finished. Every week from there on moves with it.</p>
      <label className="field">Start week {first.n} on<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
    </Dialog>
  )
}

function Sources({ c }: { c: Course }) {
  const o = c.info.option
  return <section><h2>Sources</h2><ul className="sources">{o.sources.map(x => <li key={x.url}><Out url={x.url}>{x.title}</Out><small>{[x.publisher, x.use].filter(Boolean).join('. ')}</small></li>)}{o.books.map(b => <li key={b.title}>{b.url ? <Out url={b.url}>{b.title}</Out> : b.title}<small>{[b.author, b.cost === 'free' ? 'Free book' : 'Book to buy or borrow'].filter(Boolean).join('. ')}</small></li>)}</ul></section>
}
