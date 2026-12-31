import { anchors, flat, get, mainOf, safeUrl, text, titleOf, type Get, type Page } from './net.ts'
import { kindOf } from './sort.ts'
import type { Kind, Look } from './types.ts'

type Raw = Look['materials'][number]
const MOST = 800
const json = async <T>(g: Get, url: string, signal?: AbortSignal): Promise<T | null> => { const p = await g(url, signal); try { return p.html ? JSON.parse(p.html) : null } catch { return null } }
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s|•·>»-]+|[\s|•·<«-]+$/g, '').replace(/\.?\s*[\[(]?(pdf|html)( - [\d.]+ ?[kmg]b)?[\])]?$/i, '').trim().slice(0, 140)
const fileName = (url: string) => { const f = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''; try { return decodeURIComponent(f).replace(/\.\w{2,4}$/, '').replace(/[_-]+/g, ' ') } catch { return f } }
const vague = (s: string) => s.length < 3 || /^(pdf|pptx?|slides?|notes?|here|link|download|video|audio|mp3|html|click here|view|read|watch|watch now|play|launch|open|get|questions|questions and solutions|answers|tex|ps|zip|solutions?|files?|next.*|previous.*|\W+)$/i.test(s)
const done = (url: string, title: string, materials: Raw[], outline: string): Look => {
  const seen = new Map<string, Raw>()
  const pdfs = new Set(materials.map(m => m.url).filter(u => /\.pdf$/i.test(u)).map(u => u.replace(/\.pdf$/i, '')))
  for (const m of materials) if (!seen.has(m.url) && !(/\.(pptx?|docx?|epub)$/i.test(m.url) && pdfs.has(m.url.replace(/\.\w+$/, '')))) seen.set(m.url, m)
  const all = [...seen.values()]
  return { url, state: 'open', title, materials: all.slice(0, MOST), outline: outline.slice(0, 9000), clipped: all.length > MOST }
}

const MIT: Record<string, Kind> = {
  'lecture-videos': 'video', videos: 'video', 'problem-solving-videos': 'video', 'demonstration-videos': 'video', 'recitation-videos': 'video', 'tutorial-videos': 'video', 'lecture-notes': 'reading', readings: 'reading', 'open-textbooks': 'reading', 'online-textbook': 'reading', 'recitation-notes': 'reading', 'problem-solving-notes': 'reading',
  'problem-sets': 'homework', 'problem-set-solutions': 'answers', exams: 'exam', 'exam-solutions': 'examAnswers', projects: 'project', 'projects-with-examples': 'project', 'written-assignments': 'homework', 'written-assignments-with-examples': 'homework', 'programming-assignments': 'homework', 'programming-assignments-with-examples': 'homework',
  'activity-assignments': 'homework', 'activity-assignments-with-examples': 'homework', 'presentation-assignments': 'project', 'design-assignments': 'project', 'laboratory-assignments': 'homework', labs: 'homework',
}
async function mit(g: Get, course: string, signal?: AbortSignal): Promise<Look | null> {
  const root = `https://ocw.mit.edu/courses/${course}/`
  const [home, down] = await Promise.all([g(root, signal), g(root + 'download/', signal)])
  if (home.state !== 'open') return { url: root, state: home.state, title: '', materials: [], outline: '', clipped: false }
  const lists = [...down.html.matchAll(/id="?resource-list-container-([\w-]+)/g)].map(m => m[1])
  const order = [...new Set(anchors(home.html, root).map(a => a.url).filter(u => u.startsWith(root + 'pages/')))].slice(0, 30)
  const [groups, pages] = await Promise.all([Promise.all(lists.map(async l => [l, (await g(`${root}lists/${l}/`, signal)).html || (down.html.split(`id="resource-list-container-${l}"`)[1] ?? '')] as const)), Promise.all(order.map(u => g(u, signal)))])
  const kinds = new Map<string, { kind: Kind; title: string; keyed: boolean }>()
  for (const [l, html] of groups) {
    const kind = MIT[l]
    if (!kind) continue
    for (const m of html.matchAll(/<a\b[^>]*resource-list-title[^>]*>[\s\S]*?<\/a>/g)) {
      const a = anchors(m[0], root)[0]
      if (!a) continue
      const named = kindOf(a.label, a.url), was = kinds.get(a.url)
      const pair = !!was && [was.kind, kind].sort().join() === 'answers,homework' || !!was && [was.kind, kind].sort().join() === 'exam,examAnswers'
      const sol = named.kind === 'answers' || named.kind === 'examAnswers'
      if (!was) kinds.set(a.url, { kind, title: a.label, keyed: false })
      else if (pair) kinds.set(a.url, { kind: kind === 'exam' || kind === 'examAnswers' ? (sol ? 'examAnswers' : 'exam') : (sol ? 'answers' : 'homework'), title: was.title, keyed: !sol })
    }
  }
  const out: Raw[] = [], placed = new Set<string>()
  const put = (url: string, label: string, page = '') => {
    const k = kinds.get(url)
    if (!k || placed.has(url)) return
    placed.add(url)
    const own = tidy(k.title), said = tidy(label)
    const coded = /\.(pdf|docx?|pptx?)$/i.test(k.title) || /^mit\w*[_ ]/i.test(own) || /^[a-z]*\d*[a-z]*_\w+$/i.test(own)
    const name = !coded ? own : said.length > 3 ? said : fileName(root + own)
    out.push({ kind: k.kind, title: page && !name.toLowerCase().includes(page.toLowerCase()) && (/^(problems?|solutions?|lecture summary|exam|notes?|summary|readings?|slides?|quiz|handout|transcript|assignment)$/i.test(name)) ? `${page}: ${name}` : name, url, keyed: k.keyed })
  }
  for (const p of pages) { const page = titleOf(p.html).split('|')[0].trim(); for (const a of anchors(mainOf(p.html), p.url)) put(a.url, a.label, page) }
  for (const [u, k] of kinds) put(u, k.title)
  const section = (name: string) => { const i = order.findIndex(u => new RegExp(`/${name}`).test(u)); return i < 0 ? '' : `${name}\n${text(mainOf(pages[i].html)).slice(0, 5000)}\n` }
  return done(root, titleOf(home.html).split('|')[0].trim(), out, section('syllabus') + section('calendar') + section('readings'))
}

interface Tree { title: string; slug?: string; toc_type?: string; contents?: Tree[] }
async function openstax(g: Get, slug: string, signal?: AbortSignal): Promise<Look | null> {
  const [found, rex] = await Promise.all([json<{ items: { title: string; cnx_id: string }[] }>(g, `https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&slug=${encodeURIComponent(slug)}&fields=title,cnx_id`, signal), json<{ archiveUrl: string; books: Record<string, { defaultVersion: string }> }>(g, 'https://openstax.org/rex/release.json', signal)])
  const book = found?.items[0], v = book && rex?.books[book.cnx_id]?.defaultVersion
  if (!book || !v || !rex) return null
  const toc = await json<{ tree: Tree }>(g, `https://openstax.org${rex.archiveUrl}/contents/${book.cnx_id}@${v}.json`, signal)
  if (!toc) return null
  const out: Raw[] = [], outline: string[] = []
  const walk = (t: Tree, chapter: string) => {
    const name = flat(t.title)
    if (t.contents) { if (t.toc_type === 'chapter') outline.push(name); const c = t.toc_type === 'chapter' ? name.match(/\d+/)?.[0] ?? '' : chapter; for (const x of t.contents) walk(x, c || (/answer key/i.test(name) ? 'key' : chapter)); return }
    if (!t.slug || /^(preface|index|references|bibliography|further reading|key equations|key terms|key concepts|summary|chapter summary|chapter review|for further exploration|suggested reading|collaborative group activities|appendix.*units)$/i.test(name)) return
    const url = `https://openstax.org/books/${slug}/pages/${t.slug}`
    const work = /exercise|review questions|problems|critical thinking|test prep|practice test|figuring for yourself|thought questions|homework|short answer|multiple choice|discussion questions/i.test(name)
    const kind: Kind = chapter === 'key' || /answer key|solutions/i.test(name) ? 'answers' : work ? 'homework' : 'reading'
    out.push({ kind, title: /^\d/.test(name) || !chapter ? name : `Chapter ${chapter}: ${name}`, url, keyed: false })
  }
  walk(toc.tree, '')
  return done(`https://openstax.org/details/books/${slug}`, book.title, out, outline.join('\n'))
}

function playlist(page: Page): Look | null {
  const raw = page.html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/)?.[1]
  if (!raw) return null
  const out: Raw[] = []
  let data: any
  try { data = JSON.parse(raw) } catch { return null }
  const walk = (o: any) => {
    if (!o || typeof o !== 'object') return
    const a = o.lockupViewModel, b = o.playlistVideoRenderer
    if (a?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') out.push({ kind: 'video', title: tidy(a.metadata?.lockupMetadataViewModel?.title?.content ?? ''), url: `https://www.youtube.com/watch?v=${a.contentId}`, keyed: false })
    if (b?.videoId) out.push({ kind: 'video', title: tidy(b.title?.runs?.[0]?.text ?? b.title?.simpleText ?? ''), url: `https://www.youtube.com/watch?v=${b.videoId}`, keyed: false })
    for (const v of Array.isArray(o) ? o : Object.values(o)) walk(v)
  }
  walk(data)
  const meta = data.metadata?.playlistMetadataRenderer
  return out.length ? { ...done(page.url, meta?.title ?? '', out, meta?.description ?? ''), clipped: raw.includes('continuationCommand') && out.length >= 100 } : null
}

const JUNK = /\/@api\/|\/(login|signin|signup|register|cart|privacy|terms|contact|about|donate|give|help|faq|accessibility|search|tag|category|feed|share|calendar\/view)\b|[?&](share|replytocom|action|printable)=|\.(jpg|jpeg|png|gif|svg|css|js|zip|gz|mp3|ico|webp|xml|json|exe|dmg)$/i
const PLACES = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|coursera\.org|edx\.org|archive\.org|gutenberg\.org)$/
const BOOKISH = /\.(pdf|epub|docx?|pptx?)$/i
async function site(g: Get, first: Page, signal?: AbortSignal): Promise<Look> {
  const start = new URL(first.url), home = titleOf(first.html)
  const dir = start.pathname.endsWith('/') ? start.pathname : /\.\w{2,5}$/.test(start.pathname) ? start.pathname.replace(/[^/]*$/, '') : start.pathname + '/'
  const leaf = dir.split('/').filter(Boolean).pop() ?? ''
  const inside = (u: URL) => u.hostname === start.hostname && u.pathname !== start.pathname && u.pathname !== '/' && (u.pathname.startsWith(dir) || (/\d/.test(leaf) && u.pathname.includes(`/${leaf}/`)))
  const out: Raw[] = [], names = new Map<string, string>()
  const once = new Set([first.url, first.url.replace(/\/$/, '')])
  const gather = (p: Page, next: string[]) => {
    let last = ''
    const own = names.get(p.url) ?? ''
    for (const a of anchors(mainOf(p.html), p.url)) {
      const u = new URL(a.url), label = tidy(a.label)
      if (!vague(label)) last = label
      if (JUNK.test(u.pathname + u.search) || once.has(a.url)) continue
      const doc = BOOKISH.test(u.pathname), watch = /youtube\.com\/watch|youtu\.be\/|vimeo\.com\/\d|coursera\.org\/(learn\/[^/]+\/)?lecture\//.test(a.url)
      const child = inside(u)
      if (!doc && !watch && !child) continue
      once.add(a.url)
      const kind = kindOf(label, a.url), near = tidy(a.near), file = tidy(fileName(a.url))
      const title = !vague(label) ? label : !vague(near) ? `${near}${label.length > 3 && !/^(watch|play|view|open|here|link|click|download|get|launch)/i.test(label) ? ': ' + label : ''}` : file
      names.set(a.url, title)
      if (child && !doc) next.push(a.url)
      out.push({ ...(kind.kind === 'page' || kind.kind === 'reading' ? kindOf(title, a.url) : kind), title: watch && vague(label) && vague(near) ? own || last || home : title || last, url: a.url })
    }
  }
  const deep: string[] = []
  gather(first, deep)
  const second = await Promise.all(deep.slice(0, 45).map(u => g(u, signal)))
  const texts: string[] = []
  second.forEach((p, i) => {
    if (p.state === 'dead') { const at = out.findIndex(m => m.url === deep[i]); if (at >= 0) out.splice(at, 1); return }
    if (!p.html) return
    const at = out.find(m => m.url === deep[i])
    if (at && at.kind === 'page') { if (/youtube(-nocookie)?\.com\/embed|<video\b|player\.vimeo/i.test(p.html) || /^(lecture|session|episode) ?\d/i.test(at.title) || /\/lecture-?\d/.test(at.url)) { at.kind = 'video'; for (const a of anchors(p.html, p.url)) once.add(a.url) } }
    const before = out.length
    if (/syllabus|schedule|calendar|assignments?$/i.test(deep[i] + ' ' + (at?.title ?? ''))) texts.push(text(mainOf(p.html)).slice(0, 3500))
    gather({ ...p, url: p.url }, [])
    if (at && /^(exam|homework|project)$/.test(at.kind) && out.slice(before).some(m => m.kind === at.kind)) out.splice(out.indexOf(at), 1)
  })
  return done(first.url, home, out, text(mainOf(first.html)).slice(0, 4500) + '\n' + texts.join('\n'))
}

export const GATED = /^(notice|log ?in|sign in|access denied|just a moment|attention required|are you a robot|security check)\b/i
export const GONE = /\b(page not found|404 not found|error 404|page (?:you requested )?(?:could not|cannot) be found)\b/i
const cache = new Map<string, { at: number; look: Promise<Look> }>()
export function look(raw: string, signal?: AbortSignal, g: Get = get): Promise<Look> {
  const url = safeUrl(raw)
  const dead: Look = { url: raw, state: 'dead', title: '', materials: [], outline: '', clipped: false }
  if (!url) return Promise.resolve(dead)
  const had = cache.get(url)
  if (had && Date.now() - had.at < 3600000) return had.look
  const run = (async (): Promise<Look> => {
    const u = new URL(url)
    const course = u.hostname.endsWith('ocw.mit.edu') && u.pathname.match(/^\/courses\/([\w-]+)/)?.[1]
    if (course) return (await mit(g, course, signal))!
    const book = u.hostname === 'openstax.org' && u.pathname.match(/^\/(?:details\/)?books\/([\w-]+)/)?.[1]
    if (book) { const b = await openstax(g, book, signal); if (b) return b }
    const list = /youtube\.com$/.test(u.hostname) && u.searchParams.get('list')
    const at = list ? `https://www.youtube.com/playlist?list=${encodeURIComponent(list)}` : url
    let p = await g(at, signal)
    if (p.state === 'blocked' || (list && !playlist(p))) { await new Promise(r => setTimeout(r, 1200)); p = await g(at, signal) }
    if (p.state !== 'open') return { ...dead, url, state: p.state }
    if (list) { const l = playlist(p); return l ?? { ...dead, url, state: /playlist does not exist|"alertRenderer"/i.test(p.html) ? 'dead' : 'blocked' } }
    if (/youtube\.com$|youtu\.be$/.test(u.hostname)) { const t = titleOf(p.html).replace(/ - YouTube$/, ''); return t && t !== '- YouTube' ? { ...dead, url, state: 'open', title: t, materials: [{ kind: 'video', title: tidy(t), url, keyed: false }] } : dead }
    if (!p.html) return { ...dead, url: p.url, state: 'open', title: fileName(p.url), materials: [{ ...kindOf(fileName(p.url), p.url), title: tidy(fileName(p.url)), url: p.url }] }
    if (GATED.test(titleOf(p.html))) return { ...dead, url, state: 'blocked' }
    if (GONE.test(titleOf(p.html))) return dead
    const s = await site(g, p, signal)
    if (!s.materials.length || PLACES.test(u.hostname) && s.materials.length < 3) s.materials.unshift({ kind: 'page', title: tidy(s.title) || u.hostname, url: p.url, keyed: false })
    return s
  })()
  cache.set(url, { at: Date.now(), look: run })
  run.then(l => { if (l.state === 'blocked') cache.delete(url) }, () => cache.delete(url))
  return run
}

export interface Listing { title: string; url: string; about: string }
let shelf: { at: number; list: Promise<Listing[]> } | null = null
export function shelves(signal?: AbortSignal, g: Get = get): Promise<Listing[]> {
  if (shelf && Date.now() - shelf.at < 24 * 3600000) return shelf.list
  const list = (async () => {
    const [books, yale] = await Promise.all([json<{ items: { title: string; book_state: string; meta: { slug: string; locale: string } }[] }>(g, 'https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&fields=title,book_state&limit=250&locale=en', signal), g('https://oyc.yale.edu/courses', signal)])
    const y = new Map<string, Listing>()
    for (const a of anchors(yale.html, 'https://oyc.yale.edu/courses')) if (/^\/[\w-]+\/[a-z]+-\d+\w*(-\d+)?$/.test(new URL(a.url).pathname) && a.label) y.set(a.url, { title: a.label, url: a.url, about: 'Open Yale Courses' })
    return [...y.values(), ...(books?.items ?? []).filter(b => b.book_state === 'live' && b.meta.locale === 'en').map(b => ({ title: b.title, url: `https://openstax.org/details/books/${b.meta.slug}`, about: 'OpenStax textbook' }))].sort((a, b) => a.url.localeCompare(b.url))
  })()
  shelf = { at: Date.now(), list }
  list.then(l => { if (!l.length) shelf = null }, () => { shelf = null })
  return list
}

interface Hit { title: string; url: string; course_feature: string[]; platform?: { code: string }; offered_by?: { name: string }; runs?: { semester?: string; year?: number; instructors?: { full_name: string }[] }[] }
export async function catalog(subject: string, signal?: AbortSignal, g: Get = get): Promise<Listing[]> {
  const r = await json<{ results: Hit[] }>(g, 'https://api.learn.mit.edu/api/v1/learning_resources_search/?' + new URLSearchParams({ q: subject, resource_type: 'course', platform: 'ocw', limit: '14' }), signal)
  return (r?.results ?? []).filter(x => x.url).map(x => ({ title: x.title, url: x.url, about: [`MIT OpenCourseWare`, x.runs?.[0]?.year ?? '', x.runs?.[0]?.instructors?.slice(0, 2).map(i => i.full_name).join(', ') ?? '', (x.course_feature ?? []).join(', ')].filter(Boolean).join(' | ') }))
}
