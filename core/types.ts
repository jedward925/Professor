export type Kind = 'video' | 'reading' | 'homework' | 'answers' | 'exam' | 'examAnswers' | 'project' | 'page'
export type Role = 'main' | 'video' | 'reading' | 'homework' | 'answers' | 'exam' | 'project'
export type Cost = 'free' | 'signup' | 'paid'
export type Basis = 'full' | 'combined' | 'assembled'
export type Level = 'new' | 'some' | 'strong'
export type State = 'open' | 'blocked' | 'dead'

export interface Material { id: string; kind: Kind; title: string; url: string; source: number; keyed: boolean }
export interface Look { url: string; state: State; title: string; materials: Omit<Material, 'id' | 'source'>[]; outline: string; clipped: boolean }
export interface Pick { url: string; title: string; publisher: string; role: Role; cost: Cost; use: string }
export interface Source extends Pick { state: State; count: number }
export interface Book { title: string; author: string; cost: 'free' | 'paid'; url: string }
export interface Counts { video: number; reading: number; homework: number; answers: number; exam: number; examAnswers: number; project: number }
export interface Option {
  title: string; school: string; teacher: string; year: string; basis: Basis; level: string; why: string; missing: string[]
  sources: Source[]; materials: Material[]; outline: string; counts: Counts; books: Book[]; weeks: number
}
export interface Found { subject: string; verdict: 'solid' | 'patchy' | 'thin'; note: string; before: { topic: string; why: string }[]; options: Option[]; nearby: string[] }
export interface Search { id: number; subject: string; level: Level; state: 'running' | 'done' | 'failed'; stages: string[]; error: string; found: Found | null; made: number; dollars: number }

export type ItemKind = 'watch' | 'read' | 'homework' | 'exam' | 'project' | 'practice'
export interface Group { name: string; percent: number }
export interface Item { id: number; week: number; kind: ItemKind; title: string; refs: string[]; keys: string[]; group: string; minutes: number; made: boolean; due: string; done: number }
export interface Week { n: number; title: string; aim: string; starts: string; items: Item[] }
export interface CourseInfo { subject: string; option: Omit<Option, 'materials' | 'outline'>; before: Found['before'] }
export interface Course { id: number; title: string; info: CourseInfo; starts: string; hours: number; groups: Group[]; weighed: 'published' | 'suggested'; note: string; weeks: Week[]; materials: Record<string, Material>; made: number; share: Share }
export interface Share { real: number; made: number; percent: number }
export interface CourseCard { id: number; title: string; school: string; weeks: number; week: number; done: number; total: number; next: string; share: Share }
