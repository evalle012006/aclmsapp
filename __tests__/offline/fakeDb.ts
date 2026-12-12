// A real SQLite (node:sqlite, in memory) behind the expo-sqlite async API the app uses.
// Same tables as src/offline/db.ts; no encryption here (db.ts refuses to run without it on phones).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require("node:sqlite");

export function makeFakeDb() {
  const d = new DatabaseSync(":memory:");
  d.exec(`
    CREATE TABLE outbox (request_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, endpoint TEXT NOT NULL,
      payload TEXT NOT NULL, group_id TEXT, entry_date TEXT, label TEXT, status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, response TEXT, entered_at TEXT NOT NULL, sent_at TEXT);
    CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE snapshot (k TEXT PRIMARY KEY, v TEXT NOT NULL, saved_at TEXT NOT NULL);
  `);
  return {
    raw: d,
    async runAsync(sql: string, ...args: any[]) { const r = d.prepare(sql).run(...args); return { changes: Number(r.changes) }; },
    async getAllAsync(sql: string, ...args: any[]) { return d.prepare(sql).all(...args); },
    async getFirstAsync(sql: string, ...args: any[]) { return d.prepare(sql).get(...args) ?? null; },
    async execAsync(sql: string) { d.exec(sql); },
  };
}
