import { DatabaseSync } from 'node:sqlite'

export const SCHEMA_VERSION = 1
const V1 = `
create table settings(key text primary key, value text not null) without rowid;
create table searches(id integer primary key, subject text not null, level text not null, state text not null, stages text not null default '[]', error text not null default '', found text, made integer not null, dollars real not null default 0);
create table courses(id integer primary key, title text not null, info text not null, groups text not null, weighed text not null, note text not null, starts text not null, hours integer not null, weeks text not null, materials text not null, made integer not null, trashed integer not null default 0);
create table items(id integer primary key, course_id integer not null references courses(id) on delete cascade, week integer not null, position integer not null, kind text not null, title text not null, refs text not null, keys text not null, grp text not null, minutes integer not null, made integer not null, due text not null, done integer not null default 0);
create index items_course on items(course_id, week, position);
create index items_due on items(done, due);
create table spend(id integer primary key, what text not null, dollars real not null, at integer not null);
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
