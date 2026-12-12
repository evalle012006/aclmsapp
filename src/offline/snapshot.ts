import { getDb } from "./db";

// Field snapshot: the last answer of each read the app needs offline (settings, groups,
// group sheets). A read that gets no answer falls back to the stored copy. Max age: the
// copy must be from the current LMS business day (normal) or, with the branch offline
// flag (calamity), whatever was last downloaded; the sheet tells staff how old it is.

// axios error with no response = no signal / timeout (not a refusal from LMS)
export const isNoAnswer = (e: any) => !!e?.isAxiosError && !e.response;

export interface Snap<T> { value: T; savedAt: string; fromPhone: boolean }

export async function putSnap(k: string, v: any) {
  try {
    const db = await getDb();
    await db.runAsync(
      "INSERT INTO snapshot (k, v, saved_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, saved_at = excluded.saved_at",
      k, JSON.stringify(v), new Date().toISOString()
    );
  } catch {
    // offline store unavailable (Expo Go): reads still work online
  }
}

export async function getSnap<T>(k: string): Promise<{ value: T; savedAt: string } | null> {
  try {
    const db = await getDb();
    const r = await db.getFirstAsync<{ v: string; saved_at: string }>("SELECT v, saved_at FROM snapshot WHERE k = ?", k);
    return r ? { value: JSON.parse(r.v) as T, savedAt: r.saved_at } : null;
  } catch {
    return null;
  }
}

// Online first; on "no answer" use the phone's copy. A refusal (LMS answered) is never hidden.
export async function readThrough<T>(k: string, fetcher: () => Promise<T>): Promise<Snap<T>> {
  try {
    const value = await fetcher();
    void putSnap(k, value);
    return { value, savedAt: new Date().toISOString(), fromPhone: false };
  } catch (e) {
    if (!isNoAnswer(e)) throw e;
    const s = await getSnap<T>(k);
    if (!s) throw e;
    return { ...s, fromPhone: true };
  }
}
