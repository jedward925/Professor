import type { Counts, Kind, Material } from './types.ts'

const words = (s: string) => { let x = s; try { x = decodeURIComponent(s) } catch {} return ' ' + x.toLowerCase().replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').replace(/[^a-z0-9]+/g, ' ') + ' ' }
const SOL = / (sol|sols|soln|solns|solutions|solved|answers|answer key|solution key|exam key|key|markscheme|mark scheme|(set|homework|hw|exam|midterm|quiz|assignment|test|final|ps)( \d+)? (solution|key)) $| (sol|sols|soln|solns|solutions|answers|answer key|solution key|markscheme|mark scheme) /
const EXAM = / (exam|exams|midterm|midterms|final exam|final test|finals|quiz|quizzes|test \d+|prelim|examination|final (key|answer key|sol|sols|soln|solution|solutions|answers)|final \d+ (key|sol|sols|soln|solution|solutions|answers)) /
const WORK = / (problem set|problem sets|pset|psets|ps \d+|homework|homeworks|hw|hw \d+|assignment|assignments|exercise|exercises|worksheet|worksheets|problems|practice problems|review questions|tutorial sheet|example sheet|problem sheet) /
const BIG = / (project|projects|essay|essays|term paper|paper topic|paper topics|writing assignment|lab \d+|labs|portfolio) /
const SEEN = / (lecture video|video lecture|videos|video|watch) /

export function kindOf(label: string, url: string): { kind: Kind; keyed: boolean } {
  const u = new URL(url), l = words(label), f = words(u.pathname.split('/').filter(Boolean).slice(-1)[0]?.replace(/\.(pdf|epub|docx?|pptx?|html?|mp4)$/i, '') ?? ''), t = l.trimEnd() + ' ' + f.trimStart()
  const tube = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/.test(u.hostname)
  if (tube || /\(\d+ min/.test(label)) return { kind: 'video', keyed: false }
  const sol = SOL.test(l) || SOL.test(f), both = / (and|with|w) (solution|solutions|answers|answer key) /.test(l) || / questions and answers /.test(l)
  if (EXAM.test(t)) return sol && !both ? { kind: 'examAnswers', keyed: false } : { kind: 'exam', keyed: both }
  if (BIG.test(t) && !sol) return { kind: 'project', keyed: false }
  if (WORK.test(t) || sol) return sol && !both ? { kind: 'answers', keyed: false } : { kind: 'homework', keyed: both }
  if (SEEN.test(l) || /\/(video|videos|lecture-videos)\//.test(u.pathname) || /\.mp4$/i.test(u.pathname)) return { kind: 'video', keyed: false }
  return { kind: /\.(pdf|epub|docx?|pptx?)$/i.test(u.pathname) ? 'reading' : 'page', keyed: false }
}

export function count(m: Pick<Material, 'kind' | 'keyed'>[]): Counts {
  const n = (k: Kind) => m.filter(x => x.kind === k).length
  return { video: n('video'), reading: n('reading') + n('page'), homework: n('homework'), answers: n('answers') + m.filter(x => x.kind === 'homework' && x.keyed).length, exam: n('exam'), examAnswers: n('examAnswers') + m.filter(x => x.kind === 'exam' && x.keyed).length, project: n('project') }
}
