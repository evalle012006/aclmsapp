import { api } from "@/services/api";
import { getDb } from "./db";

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
  groupId?: string; entryDate?: string; label?: string;
}) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO outbox (request_id, user_id, kind, endpoint, payload, group_id, entry_date, label, entered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    item.requestId, item.userId, item.kind, item.endpoint, JSON.stringify(item.payload),
    item.groupId ?? null, item.entryDate ?? null, item.label ?? null, new Date().toISOString()
  );
}

// Edit before sync (Donie): allowed only while it has not started sending. Keeps its request id.
export async function updateQueued(requestId: string, payload: any): Promise<boolean> {
  const db = await getDb();
  const r = await db.runAsync(
    "UPDATE outbox SET payload = ?, last_error = NULL WHERE request_id = ? AND status = 'queued'",
    JSON.stringify(payload), requestId
  );
  return r.changes > 0;
}

// A queued, unsent save is simply deleted. Once sent, use the online revert.
export async function deleteQueued(requestId: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.runAsync("DELETE FROM outbox WHERE request_id = ? AND status = 'queued'", requestId);
  return r.changes > 0;
}

export async function listOutbox(userId: string, statuses: OutboxStatus[] = ["queued", "sending", "conflict"]) {
  const db = await getDb();
  const marks = statuses.map(() => "?").join(",");
  return db.getAllAsync<OutboxItem>(
    `SELECT * FROM outbox WHERE user_id = ? AND status IN (${marks}) ORDER BY entered_at`, userId, ...statuses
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
    "SELECT * FROM outbox WHERE user_id = ? AND status = 'queued' ORDER BY entered_at", userId
  );
  for (const it of items) {
    await db.runAsync("UPDATE outbox SET status = 'sending', attempts = attempts + 1 WHERE request_id = ?", it.request_id);
    try {
      const res = await api.post(it.endpoint, JSON.parse(it.payload), {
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
      const ok = res.status >= 200 && res.status < 300 && body?.success !== false && !body?.error;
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
