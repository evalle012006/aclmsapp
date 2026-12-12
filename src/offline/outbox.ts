import { api } from "@/services/api";
import { getDb } from "./db";
import { hasUploads, runUploads } from "./uploads";

// Outbox: a save tapped on the phone is stored here with its request id and sent when there
// is signal. The request id is made once, when staff tap Save, and never changes, so lms
// (request_receipts) answers a resend with the first answer: nothing posts twice.
// Nothing is "pending" on the server: once it arrives it posts like a web save.

export type OutboxStatus = "queued" | "sending" | "done" | "conflict";
export interface OutboxItem {
  request_id: string;
  user_id: string;
  kind: string; // 'collection' | 'withdrawal' | 'loan' | 'laf' | 'ci' | 'revert'
  endpoint: string;
  payload: string;
  group_id: string | null;
  entry_date: string | null;
  label: string | null;
  status: OutboxStatus;
  attempts: number;
  last_error: string | null;
  response: string | null;
  entered_at: string;
  sent_at: string | null;
}

export async function enqueue(item: {
  requestId: string; userId: string; kind: string; endpoint: string; payload: any;
  groupId?: string; entryDate?: string; label?: string; triedOnline?: boolean;
}) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO outbox (request_id, user_id, kind, endpoint, payload, group_id, entry_date, label, entered_at, attempts)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${item.triedOnline ? 1 : 0})`,
    item.requestId, item.userId, item.kind, item.endpoint, JSON.stringify(item.payload),
    item.groupId ?? null, item.entryDate ?? null, item.label ?? null, new Date().toISOString()
  );
}

// Edit before sync (Donie): allowed only while it was never sent. Once a send was tried, LMS may
// already hold it, and a resend with the same id would return the OLD answer, so the edit
// would be lost silently. Then it must sync first and be changed with revert.
export async function updateQueued(requestId: string, payload: any): Promise<boolean> {
  const db = await getDb();
  const r = await db.runAsync(
    "UPDATE outbox SET payload = ?, last_error = NULL WHERE request_id = ? AND status = 'queued' AND attempts = 0",
    JSON.stringify(payload), requestId
  );
  return r.changes > 0;
}

// A queued, unsent save is simply deleted. Once sent, use the online revert.
// Only if it was never sent: a tried send may already be on LMS.
export async function deleteQueued(requestId: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.runAsync("DELETE FROM outbox WHERE request_id = ? AND status = 'queued' AND attempts = 0", requestId);
  return r.changes > 0;
}

export async function listOutbox(userId: string, statuses: OutboxStatus[] = ["queued", "sending", "conflict"]) {
  const db = await getDb();
  const marks = statuses.map(() => "?").join(",");
  return db.getAllAsync<OutboxItem>(
    `SELECT * FROM outbox WHERE user_id = ? AND status IN (${marks}) ORDER BY entered_at, rowid`, userId, ...statuses
  );
}

export async function unsentCount(userId: string): Promise<number> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM outbox WHERE user_id = ? AND status IN ('queued','sending','conflict')", userId
  );
  return r?.n ?? 0;
}

// The app was killed mid-send: send it again with the same id (lms dedupes).
export async function recoverInterrupted() {
  const db = await getDb();
  await db.runAsync("UPDATE outbox SET status = 'queued' WHERE status = 'sending'");
}

let running: Promise<SyncResult> | null = null;
export interface SyncResult { sent: number; conflicts: number; stoppedOffline: boolean }

// Oldest first, one at a time, so a close-account never arrives before its day's collection.
// Stops at the first "no answer" (no signal); a refusal becomes a conflict for the BM.
export function syncOutbox(userId: string): Promise<SyncResult> {
  if (!running) running = runSync(userId).finally(() => { running = null; });
  return running;
}

async function runSync(userId: string): Promise<SyncResult> {
  const db = await getDb();
  const out: SyncResult = { sent: 0, conflicts: 0, stoppedOffline: false };
  const items = await db.getAllAsync<OutboxItem>(
    "SELECT * FROM outbox WHERE user_id = ? AND status = 'queued' ORDER BY entered_at, rowid", userId
  );
  for (const it of items) {
    await db.runAsync("UPDATE outbox SET status = 'sending', attempts = attempts + 1 WHERE request_id = ?", it.request_id);
    try {
      // Only items that carry photos (Add Loan kept on phone): upload them first. A failed
      // upload has no answer from LMS either, so it is handled like no signal below.
      let body0 = JSON.parse(it.payload);
      if (hasUploads(body0)) {
        body0 = await runUploads(body0, (p) => db.runAsync("UPDATE outbox SET payload = ? WHERE request_id = ?", JSON.stringify(p), it.request_id).then(() => undefined));
      }
      const res = await api.post(it.endpoint, body0, {
        headers: { "X-Request-Id": it.request_id, "X-Entered-At": it.entered_at, "X-Offline": "1" },
        timeout: 60000,
        validateStatus: () => true,
      });
      const body = res.data;
      if (res.status === 409 && /processing|in progress/i.test(String(body?.message ?? ""))) {
        // lms is still working on this id: try again later, same id.
        await db.runAsync("UPDATE outbox SET status = 'queued', last_error = ? WHERE request_id = ?", "Still processing on LMS", it.request_id);
        continue;
      }
      // Batch endpoints (CI offline-sync) answer success:true with a failed item inside.
      const itemFailed = Array.isArray(body?.results) ? body.results.find((r: any) => r?.success === false) : null;
      if (itemFailed) body.message = itemFailed.error ?? body.message;
      const ok = res.status >= 200 && res.status < 300 && body?.success !== false && !body?.error && !itemFailed;
      if (ok) {
        await db.runAsync(
          "UPDATE outbox SET status = 'done', response = ?, sent_at = ?, last_error = NULL WHERE request_id = ?",
          JSON.stringify(body ?? null), new Date().toISOString(), it.request_id
        );
        out.sent++;
      } else {
        await db.runAsync(
          "UPDATE outbox SET status = 'conflict', response = ?, last_error = ? WHERE request_id = ?",
          JSON.stringify(body ?? null), String(body?.message ?? `LMS answered ${res.status}`), it.request_id
        );
        out.conflicts++;
      }
    } catch (e: any) {
      // No answer: leave it queued with the same id and stop for now.
      await db.runAsync("UPDATE outbox SET status = 'queued', last_error = ? WHERE request_id = ?", String(e?.message ?? e), it.request_id);
      out.stoppedOffline = true;
      break;
    }
  }
  return out;
}

// Keep a save on the phone (no answer from LMS). One queued collection per group and day:
// saving the same group again replaces the queued one (edit before sync, same request id).
export async function queueSave(item: {
  requestId: string; userId: string; kind: string; endpoint: string; payload: any;
  groupId?: string; entryDate?: string; label?: string; replaceSameGroup?: boolean; triedOnline?: boolean;
}): Promise<string> {
  const db = await getDb();
  if (item.replaceSameGroup && item.groupId) {
    const existing = await db.getFirstAsync<{ request_id: string }>(
      "SELECT request_id FROM outbox WHERE user_id = ? AND kind = ? AND group_id = ? AND entry_date IS ? AND status = 'queued'",
      item.userId, item.kind, item.groupId, item.entryDate ?? null
    );
    if (existing && (await updateQueued(existing.request_id, item.payload))) return existing.request_id;
    if (existing) throw new Error("An earlier save for this group may already be on LMS. Send it first (Unsent entries), then change it with revert.");
  }
  const already = await db.getFirstAsync("SELECT 1 FROM outbox WHERE request_id = ?", item.requestId);
  if (already) return item.requestId; // same tap again: already kept
  await enqueue(item);
  return item.requestId;
}

export async function queuedForGroup(userId: string, groupId: string) {
  const db = await getDb();
  return db.getAllAsync<OutboxItem>(
    "SELECT * FROM outbox WHERE user_id = ? AND group_id = ? AND status IN ('queued','sending','conflict') ORDER BY entered_at, rowid",
    userId, groupId
  );
}

// Refused saves go to the Branch Manager (lms /v2/offline-conflicts). Reported every sync
// (lms keeps the first report per request id); once the BM resolves one, the phone drops it.
export async function syncConflicts(userId: string) {
  const db = await getDb();
  const items = await db.getAllAsync<OutboxItem>("SELECT * FROM outbox WHERE user_id = ? AND status = 'conflict' LIMIT 100", userId);
  if (!items.length) return;
  await api.post("/v2/offline-conflicts", {
    action: "report",
    items: items.map((i) => ({
      requestId: i.request_id, kind: i.kind, label: i.label, endpoint: i.endpoint, groupId: i.group_id,
      entryDate: i.entry_date, enteredAt: i.entered_at, message: i.last_error, payload: JSON.parse(i.payload),
    })),
  }, { timeout: 30000 });
  const { data } = await api.get("/v2/offline-conflicts", { params: { resolvedFor: "me" }, timeout: 20000 });
  const resolved: string[] = (data?.conflicts ?? []).map((c: any) => c.request_id);
  for (const id of resolved) await db.runAsync("DELETE FROM outbox WHERE request_id = ? AND status = 'conflict'", id);
}
