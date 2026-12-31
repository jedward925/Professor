export type Kind = 'video' | 'reading' | 'homework' | 'answers' | 'exam' | 'examAnswers' | 'project' | 'page'
export type Role = 'main' | 'video' | 'reading' | 'homework' | 'answers' | 'exam' | 'project'
export type Cost = 'free' | 'signup' | 'paid'
export type Basis = 'full' | 'combined' | 'assembled'
export type Level = 'new' | 'some' | 'strong'
export type State = 'open' | 'blocked' | 'dead'

export interface Material { id: string; kind: Kind; title: string; url: string; source: number; keyed: boolean; by?: string; why?: string }
export interface Extra { id: number; kind: 'watch' | 'read'; title: string; by: string; why: string; minutes: number; done: number }
export interface Look { url: string; state: State; title: string; materials: Omit<Material, 'id' | 'source'>[]; outline: string; clipped: boolean }
export interface Pick { url: string; title: string; publisher: string; role: Role; cost: Cost; use: string }
export interface Source extends Pick { state: State; count: number }
export interface Book { title: string; author: string; cost: 'free' | 'paid'; url: string }
export interface Counts { video: number; reading: number; homework: number; answers: number; exam: number; examAnswers: number; project: number }
export interface Option {
  title: string; school: string; teacher: string; year: string; basis: Basis; level: string; why: string; missing: string[]
  sources: Source[]; materials: Material[]; outline: string; counts: Counts; books: Book[]; weeks: number
}
export interface Found { subject: string; verdict: 'solid' | 'patchy' | 'thin'; note: string; before: { topic: string; why: string; covered?: string }[]; options: Option[]; nearby: string[] }
export interface Search { id: number; subject: string; level: Level; state: 'running' | 'done' | 'failed'; stages: string[]; error: string; found: Found | null; made: number; dollars: number }

export type ItemKind = 'watch' | 'read' | 'homework' | 'exam' | 'project' | 'practice'
export interface Group { name: string; percent: number }
export interface Item { id: number; week: number; kind: ItemKind; title: string; refs: string[]; keys: string[]; group: string; minutes: number; made: boolean; due: string; done: number; extra?: boolean }
export interface Week { n: number; title: string; aim: string; starts: string; items: Item[] }
export interface CourseInfo { subject: string; option: Omit<Option, 'materials' | 'outline'>; before: Found['before'] }
export interface Course { id: number; title: string; shelf: string; finished: string; cards: number; rough: number; info: CourseInfo; starts: string; hours: number; groups: Group[]; weighed: 'published' | 'suggested'; note: string; weeks: Week[]; materials: Record<string, Material>; extras: Record<number, Extra[]>; extra: { busy: boolean; stage: string; error: string; bare: number[] }; made: number; share: Share; standing: Standing; scores: Record<number, { state: Work['state']; percent: number | null }> }
export interface Share { real: number; made: number; percent: number }
export interface CourseCard { id: number; title: string; shelf: string; finished: string; score: number | null; cards: number; school: string; weeks: number; week: number; done: number; total: number; next: string; nextId: number; starts: string; share: Share }

export interface Graded { itemId: number; title: string; course: string; courseId: number; percent: number }

export interface BookInput { title: string; author: string; year: number; pages: number; shelf: string; topics: string[] }
export type Shelved = 'want' | 'reading' | 'read'
export interface BookHit extends BookInput { key: string; cover: number; rating: number; raters: number }
export interface LibBook extends Omit<BookInput, 'cover'> { id: number; cover: string; about: string; by: '' | 'library' | 'ai' | 'you'; error: string; finished: string; made: number; learned: number; busy: boolean; state: Shelved; rating: number; raters: number }
export interface BookLink { kind: 'course' | 'book'; id: number; title: string; why: string }
export interface Learned { id: number; bookId: number; book: string; html: string; spot: string; made: number }

export type Rating = 1 | 2 | 3 | 4
export type FactKind = 'ask' | 'fill'
export interface Card { id: number; fact_id: number; ord: number; state: 0 | 1 | 2 | 3; due_at: number; due_day: number; stability: number; difficulty: number; reps: number; lapses: number; interval: number; step: number; last_review: number }
export interface Fact { id: number; courseId: number; itemId: number | null; kind: FactKind; front: string; back: string; quote: string; spot: string; made: number }
export interface FactRow extends Fact { course: string; item: string; due: string }
export interface Tally { fresh: number; learning: number; review: number }
export interface Study { next: { card: Card; fact: FactRow; previews: Record<Rating, string> } | null; counts: Tally; waitUntil: number; undo: boolean }
export interface Note { itemId: number; courseId: number; title: string; course: string; week: number; html: string; at: number }
export type Color = 'yellow' | 'green' | 'blue' | 'pink'
export interface Rect { x: number; y: number; w: number; h: number }
export interface Mark { id: number; url: string; page: number; rects: Rect[]; quote: string; color: Color }
export type Opened = { kind: 'pdf'; url: string; file: string } | { kind: 'video'; url: string; id: string } | { kind: 'page'; url: string }
export interface Lesson { item: Item; course: string; courseId: number; aim: string; parts: Material[]; keys: Material[]; held: number; inside: boolean; before: number; after: number; note: string; work: Work | null; paper: Paper | null; busy: '' | 'grading' | 'writing'; lessons: { id: number; title: string }[] }
export type Verdict = 'full' | 'part' | 'none' | 'blank'
export interface GradeRow { label: string; question: string; yours: string; official: string; verdict: Verdict; points: number; outOf: number; why: string }
export interface Result { rows: GradeRow[]; unread: string; summary: string; review: number[]; keyed: 'official' | 'written' | 'none' }
export interface WorkFile { file: string; name: string; type: 'photo' | 'pdf' | 'text' | 'media' | 'other' }
export interface Work { state: 'draft' | 'in' | 'graded'; html: string; files: WorkFile[]; began: number; minutes: number; sent: number; result: Result | null; points: number | null; outOf: number | null; error: string }
export interface Paper { intro: string; questions: { text: string; points: number; answer: string; from: string }[] }
export interface Standing { groups: (Group & { graded: number; total: number; score: number | null })[]; score: number | null }

export interface Check { missed: { what: string; lesson: number; title: string }[]; wrong: { quote: string; why: string; lesson: number; title: string }[]; at: number }
export interface Rough { itemId: number; title: string; kind: ItemKind; html: string }
export interface Quote { itemId: number; title: string; part: number; page: number; quote: string }
export interface Sheet { courseId: number; course: string; week: number; title: string; aim: string; weeks: { n: number; title: string }[]; html: string; memory: string; opened: boolean; rough: Rough[]; quotes: Quote[]; check: Check | null; error: string; busy: boolean }
export interface SheetRow { n: number; title: string; starts: string; written: boolean; rough: number; start: string; at: number }
export interface Notebook { courseId: number; course: string; now: number; finished: string; weeks: SheetRow[] }
export interface Thought { id: number; text: string; made: number }
export interface Wish { id: number; subject: string; why: string; made: number }
export interface NextCourse { subject: string; kind: 'deeper' | 'applied' | 'nearby'; why: string }
export interface NextBook extends BookHit { why: string; assigned: string[] }
export interface Ideas { courses: NextCourse[]; books: NextBook[]; error: string; busy: boolean; at: number }
export interface Weak { courseId: number; course: string; week: number; title: string; lessons: { id: number; title: string }[]; questions: { key: string; itemId: number; from: string; label: string; question: string; why: string }[]; cards: { id: number; front: string; lapses: number }[]; weight: number }
export interface Dot { key: string; kind: 'shelf' | 'course' | 'book'; id: number; title: string; shelf: string; note: string; x: number; y: number }
export interface Tie { a: string; b: string; why: string; own: boolean }
export interface Atlas { dots: Dot[]; ties: Tie[]; near: { shelf: string; from: string }[]; width: number; height: number }
export interface Hit { kind: 'course' | 'lesson' | 'page' | 'note' | 'book' | 'learned' | 'card' | 'thought' | 'wish'; title: string; sub: string; to: string }
export interface Resume { itemId: number; part: number; title: string; course: string; courseId: number; kind: ItemKind; spot: string; fresh: boolean }
