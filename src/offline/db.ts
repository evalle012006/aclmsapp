import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";

// Local store for offline mode: the outbox (saves waiting to be sent) and, later, the
// field snapshot. Encrypted with SQLCipher (app.json: expo-sqlite useSQLCipher).
// Without SQLCipher in the build, PRAGMA key silently does nothing, so we check
// cipher_version and refuse to open (no money data stored unencrypted). Expo Go has no
// SQLCipher: offline mode needs a dev or EAS build.

const KEY_NAME = "offline_db_key";
const DB_NAME = "aclms-offline.db";

export class OfflineUnavailable extends Error {}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function dbKey(): Promise<string> {
  let key = await SecureStore.getItemAsync(KEY_NAME);
  if (!key) {
    const bytes = await Crypto.getRandomBytesAsync(32);
    key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await SecureStore.setItemAsync(KEY_NAME, key);
  }
  return key;
}

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  const cipher = await db.getFirstAsync<{ cipher_version: string }>("PRAGMA cipher_version");
  if (!cipher?.cipher_version) {
    await db.closeAsync();
    throw new OfflineUnavailable("This build cannot encrypt offline data. Offline mode is off.");
  }
  // hex key: x'..' form, no passphrase derivation, no quoting issues
  await db.execAsync(`PRAGMA key = "x'${await dbKey()}'"`);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS outbox (
      request_id   TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL,
      kind         TEXT NOT NULL,
      endpoint     TEXT NOT NULL,
      payload      TEXT NOT NULL,
      group_id     TEXT,
      entry_date   TEXT,
      label        TEXT,
      status       TEXT NOT NULL DEFAULT 'queued',
      attempts     INTEGER NOT NULL DEFAULT 0,
      last_error   TEXT,
      response     TEXT,
      entered_at   TEXT NOT NULL,
      sent_at      TEXT
    );
    CREATE INDEX IF NOT EXISTS outbox_user_status ON outbox (user_id, status, entered_at);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS snapshot (k TEXT PRIMARY KEY, v TEXT NOT NULL, saved_at TEXT NOT NULL);
  `);
  return db;
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) dbPromise = open().catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}

// Logout / other user: wipe everything. Caller must check unsent items first.
export async function wipeOfflineData() {
  const db = await getDb();
  await db.execAsync("DELETE FROM outbox; DELETE FROM meta; DELETE FROM snapshot;");
}

export async function getMeta(k: string) {
  const db = await getDb();
  return (await db.getFirstAsync<{ v: string }>("SELECT v FROM meta WHERE k = ?", k))?.v ?? null;
}
export async function setMeta(k: string, v: string) {
  const db = await getDb();
  await db.runAsync("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
}
