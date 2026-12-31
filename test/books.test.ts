import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { brief, lookUp } from '../core/books.ts'
import type { Brain, Write } from '../core/claude.ts'
import { Core } from '../core/core.ts'
import { useFetch } from '../core/net.ts'
import { shelfOf, topicsOf } from '../core/shelves.ts'
import type { Tools } from '../core/work.ts'

const tools: Tools = { pdf: async () => ({ text: '', pages: 1 }), photo: async b => b, words: async () => '' }
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const hit = { key: '/works/OL1W', title: 'Kites', author: 'B. Wind', year: 1998, pages: 240, cover: 7, shelf: 'Engineering and technology', topics: ['Aerodynamics'], rating: 0, raters: 0 }
let dir = '', core: Core, asked: Write[] = [], write: ((o: Write) => Promise<unknown>) | null = null
const start = () => { core = new Core(dir, () => { if (!write) throw new Error('Connect Claude in Settings first.'); return { research: async () => ({}), write: o => { asked.push(o); return write!(o) } } as Brain }, () => {}, tools) }
const web = (f: (u: string) => Response) => useFetch(async u => { const r = f(u); Object.defineProperty(r, 'url', { value: u }); return r })
const json = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } })
const settled = (id: number) => expect.poll(() => core.api.book(id).busy).toBe(false)
beforeEach(() => { asked = []; write = null; dir = mkdtempSync(join(tmpdir(), 'professor-')); start(); web(u => u.includes('covers.') ? new Response(jpeg) : json({ description: 'All about kites.' })) })
afterEach(() => { core.close(); rmSync(dir, { recursive: true }) })

test('library numbers decide the shelf', () => {
  const by = (d: string) => shelfOf([d], [])
  expect(['005.133', '153.4', '170', '512.5', '530.11', '612.8', '641.5', '781', '823', '909', '910', '920', '973'].map(by)).toEqual(['Computing', 'Psychology', 'Philosophy', 'Mathematics', 'Physics and astronomy', 'Health and medicine', 'Food and home', 'Music', 'Literature and writing', 'History', 'Geography and travel', 'Biography', 'History'])
  expect(shelfOf(['[E]', '530.11', '523.1'], [])).toBe('Physics and astronomy')
  expect(['QA-0076.60000000.H857', 'QA-0184.00000000', 'BF-0448.00000000', 'TX-0769.0', 'GV-0100.0', 'GN-0050.4'].map(l => shelfOf([], [l]))).toEqual(['Computing', 'Mathematics', 'Psychology', 'Food and home', 'Sports and games', 'Society and culture'])
  expect(shelfOf([], [])).toBe('General')
  expect(topicsOf(['Intuition', 'intuition', 'New York Times bestseller', '153.4/2', 'Tänkande', 'Cognitive psychology', 'Management', 'nyt:hardcover=2012'])).toEqual(['Intuition', 'Cognitive psychology', 'Management'])
})
test('looking up a book reads the catalog, takes an ISBN, and says when it is unreachable', async () => {
  let at = ''; web(u => { at = decodeURIComponent(u); return json({ docs: [{ key: '/works/OL5W', title: ' Kites ', author_name: ['A', 'B'], first_publish_year: 1998, ddc: ['629.1'] }, { key: '/works/OL6W', title: 'No author' }, { key: '../evil', title: 'x', author_name: ['A'] }] }) })
  expect(await lookUp('978-0-7352-1129-2')).toEqual([{ key: '/works/OL5W', title: 'Kites', author: 'A, B', year: 1998, pages: 0, cover: 0, shelf: 'Engineering and technology', topics: [], rating: 0, raters: 0 }]); expect(at).toContain('q=isbn:9780735211292')
  web(() => json({ docs: [{ key: '/works/OL1W', title: 'Le temps', author_name: ['Reinhart, Peter.'], cover_i: 1, first_publish_year: 2004, editions: { docs: [{ title: 'Time', cover_i: 2, language: ['eng'] }] } }, { key: '/works/OL2W', title: 'time', author_name: ['Peter Reinhart'], ratings_average: 4.5, ratings_count: 4, first_publish_year: 1996, ddc: ['512.5'], subject: ['Cosmologie', 'algebra'] }] }))
  expect(await lookUp('time')).toEqual([{ key: '/works/OL1W', title: 'Time', author: 'Peter Reinhart', year: 1996, pages: 0, cover: 2, shelf: 'Mathematics', topics: ['Algebra'], rating: 4.5, raters: 4 }])
  web(() => new Response('', { status: 503 })); await expect(lookUp('kites')).rejects.toThrow('could not be reached')
})
test('a description is cut at a sentence', () => {
  expect(brief({ value: 'Short.' })).toBe('Short.'); expect(brief(undefined)).toBe('')
  const long = brief('One full sentence that says something about the book and goes on for a while longer. '.repeat(9)); expect(long.length).toBeLessThanOrEqual(420); expect(long).toMatch(/longer\.$/)
})
test('without an AI a book is still sorted, described and given its cover', async () => {
  const { id, fresh } = core.api.addBook(hit); expect(fresh).toBe(true); await settled(id)
  const b = core.api.book(id); expect(b).toMatchObject({ shelf: 'Engineering and technology', topics: ['Aerodynamics'], about: 'All about kites.', by: 'library', error: '' }); expect(b.cover).toMatch(/^[\da-f]{32}\.jpg$/); expect(existsSync(join(core.files, b.cover))).toBe(true)
  expect(core.api.addBook(hit)).toEqual({ id, fresh: false }); expect(core.api.books()).toHaveLength(1)
  expect(() => core.api.sortBook(id)).toThrow('Connect Claude'); web(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }))
  const other = core.api.addBook({ ...hit, key: '/works/OL2W', title: 'Wind' }); await settled(other.id); expect(core.api.book(other.id)).toMatchObject({ cover: '', about: '' })
})
test('the AI sorts a book and links only to what is really there', async () => {
  const c = core.db.run(`insert into courses(title, info, groups, weighed, note, starts, hours, weeks, materials, made) values('Flight','{"subject":"Flight"}','[]','suggested','','2027-01-11',6,'[]','{}',1)`), old = core.api.addBook({ title: 'Sails', author: 'D', year: 0, pages: 0, shelf: 'General', topics: ['Lift'] }).id
  await settled(old); core.api.learn({ bookId: old, html: '<p>private thought</p>', spot: '' })
  write = async () => ({ shelf: 'Physics and astronomy', topics: ['Lift', 'lift', 'Drag'], about: 'Invented.', courses: [{ id: c, why: 'Both cover lift' }, { id: 99, why: 'no' }], books: [{ id: old, why: 'Wind' }] })
  const { id } = core.api.addBook(hit); await settled(id)
  expect(core.api.book(id)).toMatchObject({ shelf: 'Physics and astronomy', topics: ['Lift', 'Drag'], about: 'All about kites.', by: 'ai', links: [{ kind: 'course', id: c, title: 'Flight', why: 'Both cover lift' }, { kind: 'book', id: old, title: 'Sails' }] })
  expect(core.api.book(old).links).toEqual([{ kind: 'book', id, title: 'Kites', why: 'Wind' }]); expect(asked[0].small).toBe(true); expect(asked[0].prompt).toContain('Topics already in use: Lift'); expect(asked[0].prompt).not.toContain('private thought')
  core.api.dropBook(id, true); expect(core.api.book(old).links).toEqual([]); core.api.dropBook(id, false); expect(core.api.book(old).links).toHaveLength(1)
})
test('a failed sort keeps the book, and your own edit is never written over', async () => {
  write = async () => { throw new Error('Claude is busy.') }
  const { id } = core.api.addBook(hit); await settled(id); expect(core.api.book(id)).toMatchObject({ by: 'library', error: 'Claude is busy.', shelf: 'Engineering and technology' })
  let go = (_: unknown) => {}; write = () => new Promise(r => { go = r }); core.api.sortBook(id); await expect.poll(() => asked.length).toBe(2)
  core.api.editBook(id, { ...hit, shelf: 'History', topics: [' Mine ', ''] }); go({ shelf: 'Music', topics: ['Theirs'] }); await new Promise(r => setTimeout(r, 20))
  expect(core.api.book(id)).toMatchObject({ shelf: 'History', topics: ['Mine'], by: 'you', error: '', busy: false })
})
test('what was learned is kept, searched and undone', async () => {
  const { id } = core.api.addBook({ title: 'Kites', author: '', year: 0, pages: 0, shelf: 'nonsense', topics: [] }); await settled(id); expect(core.api.book(id).shelf).toBe('General')
  const n = core.api.learn({ bookId: id, html: '<p>A bridle sets the angle</p>', spot: 'Chapter 3' }); expect(() => core.api.learn({ bookId: id, html: '<p> </p>', spot: '' })).toThrow('Write what')
  core.api.learn({ id: n, bookId: id, html: '<p>A bridle sets the pitch</p>', spot: '' }); expect(core.api.books('PITCH')).toMatchObject([{ id, learned: 1 }]); expect(core.api.books('angle')).toEqual([]); expect(core.api.learned('bridle')).toMatchObject([{ book: 'Kites', bookId: id }])
  core.api.unlearn(n, true); expect(core.api.books('pitch')).toEqual([]); expect(core.api.book(id).notes).toEqual([]); core.api.unlearn(n, false); expect(core.api.book(id).notes).toHaveLength(1)
  core.api.finishBook(id, '2026-12-01'); expect(core.api.book(id).finished).toBe('2026-12-01'); expect(() => core.api.finishBook(id, 'soon')).toThrow('Choose a date')
})
test('an app from before books opens and keeps its data', () => {
  core.api.setSettings({ limit: 4 }); core.close(); const old = new DatabaseSync(join(dir, 'professor.db')); old.exec('drop table extras; alter table items drop column extra; drop table pages; drop table thoughts; drop table wishes; drop table ideas; drop table cleared; alter table courses drop column shelf; drop table learned; drop table books; pragma user_version=3'); old.close()
  start(); expect(core.api.books()).toEqual([]); expect(core.api.settings().limit).toBe(4)
})
