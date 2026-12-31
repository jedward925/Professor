import { DatabaseSync } from 'node:sqlite'

export const SCHEMA_VERSION = 6
export const V1 = `
create table settings(key text primary key, value text not null) without rowid;
create table searches(id integer primary key, subject text not null, level text not null, state text not null, stages text not null default '[]', error text not null default '', found text, made integer not null, dollars real not null default 0);
create table courses(id integer primary key, title text not null, info text not null, groups text not null, weighed text not null, note text not null, starts text not null, hours integer not null, weeks text not null, materials text not null, made integer not null, trashed integer not null default 0);
create table items(id integer primary key, course_id integer not null references courses(id) on delete cascade, week integer not null, position integer not null, kind text not null, title text not null, refs text not null, keys text not null, grp text not null, minutes integer not null, made integer not null, due text not null, done integer not null default 0);
create index items_course on items(course_id, week, position);
create index items_due on items(done, due);
create table spend(id integer primary key, what text not null, dollars real not null, at integer not null);
`

const V2 = `
create table notes(item_id integer primary key references items(id) on delete cascade, course_id integer not null references courses(id) on delete cascade, html text not null, text text not null, at integer not null);
create table facts(id integer primary key, course_id integer not null references courses(id) on delete cascade, item_id integer references items(id) on delete set null, kind text not null, front text not null, back text not null, quote text not null default '', spot text not null default '', text text not null, made integer not null, trashed integer not null default 0);
create index facts_course on facts(course_id);
create index facts_item on facts(item_id);
create table cards(id integer primary key, fact_id integer not null references facts(id) on delete cascade, ord integer not null, state integer not null default 0, due_at integer not null default 0, due_day integer not null default 0, stability real not null default 0, difficulty real not null default 0, reps integer not null default 0, lapses integer not null default 0, interval integer not null default 0, step integer not null default 0, last_review integer not null default 0, unique(fact_id, ord));
create index cards_due on cards(state, due_day);
create table reviews(id integer primary key, card_id integer not null references cards(id) on delete cascade, rating integer not null, was integer not null, interval integer not null, ms integer not null, at integer not null);
create index reviews_at on reviews(at);
create table marks(id integer primary key, url text not null, page integer not null, rects text not null, quote text not null, color text not null, made integer not null);
create index marks_url on marks(url);
create table places(url text primary key, spot real not null, page integer not null default 0, at integer not null) without rowid;
`

const V3 = `
create table works(item_id integer primary key references items(id) on delete cascade, state text not null default 'draft', html text not null default '', files text not null default '[]', began integer not null default 0, minutes integer not null default 0, sent integer not null default 0, result text, points real, out_of real, error text not null default '');
create table papers(item_id integer primary key references items(id) on delete cascade, body text not null, at integer not null);
`

const V4 = `
create table books(id integer primary key, key text not null default '', title text not null, author text not null default '', year integer not null default 0, pages integer not null default 0, cover text not null default '', shelf text not null, topics text not null default '[]', about text not null default '', links text not null default '[]', by text not null default '', error text not null default '', finished text not null default '', made integer not null, trashed integer not null default 0);
create table learned(id integer primary key, book_id integer not null references books(id) on delete cascade, html text not null, text text not null, spot text not null default '', made integer not null, trashed integer not null default 0);
create index learned_book on learned(book_id);
`

const V5 = `
create table pages(course_id integer not null references courses(id) on delete cascade, week integer not null, html text not null default '', text text not null default '', memory text not null default '', opened integer not null default 0, checked text not null default '', error text not null default '', at integer not null, primary key(course_id, week)) without rowid;
create table thoughts(id integer primary key, text text not null, made integer not null, trashed integer not null default 0);
create table wishes(id integer primary key, subject text not null, why text not null default '', made integer not null, trashed integer not null default 0);
create table ideas(key text primary key, body text not null default '', error text not null default '', at integer not null) without rowid;
create table cleared(key text primary key, at integer not null) without rowid;
alter table books add column state text not null default 'read';
alter table books add column rating real not null default 0;
alter table books add column raters integer not null default 0;
alter table courses add column shelf text not null default '';
`

const V6 = `
alter table items add column extra integer not null default 0;
create table extras(course_id integer primary key references courses(id) on delete cascade, error text not null default '', at integer not null);
`

export class Db {
  sql: DatabaseSync
  private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  private depth = 0
  constructor(path: string) {
    this.sql = new DatabaseSync(path)
    this.sql.exec('pragma journal_mode=wal; pragma synchronous=normal; pragma busy_timeout=3000; pragma foreign_keys=on;')
    const v = (this.sql.prepare('pragma user_version').get() as { user_version: number }).user_version
    if (v > SCHEMA_VERSION) throw new Error('These courses were saved by a newer version of Professor.')
    if (v < 1) this.tx(() => { this.sql.exec(V1); this.sql.exec('pragma user_version=1') })
    if (v < 2) this.tx(() => { this.sql.exec(V2); this.sql.exec('pragma user_version=2') })
    if (v < 3) this.tx(() => { this.sql.exec(V3); this.sql.exec('pragma user_version=3') })
    if (v < 4) this.tx(() => { this.sql.exec(V4); this.sql.exec('pragma user_version=4') })
    if (v < 5) this.tx(() => { this.sql.exec(V5); this.sql.exec('pragma user_version=5') })
    if (v < 6) this.tx(() => { this.sql.exec(V6); this.sql.exec('pragma user_version=6') })
  }
  private stmt(q: string) { let s = this.cache.get(q); if (!s) this.cache.set(q, s = this.sql.prepare(q)); return s }
  all<T = any>(q: string, ...p: any[]): T[] { return this.stmt(q).all(...p) as T[] }
  get<T = any>(q: string, ...p: any[]): T | undefined { return this.stmt(q).get(...p) as T | undefined }
  run(q: string, ...p: any[]): number { return Number(this.stmt(q).run(...p).lastInsertRowid) }
  tx<T>(fn: () => T): T {
    if (this.depth) return fn()
    this.depth++
    this.sql.exec('begin immediate')
    try { const r = fn(); this.sql.exec('commit'); return r } catch (e) { this.sql.exec('rollback'); throw e } finally { this.depth-- }
  }
  close() { this.cache.clear(); this.sql.close() }
}
