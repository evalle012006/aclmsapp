import { makeFakeDb } from "./fakeDb";

let mockDb: ReturnType<typeof makeFakeDb>;
jest.mock("@/offline/db", () => ({ getDb: async () => mockDb }));
const mockPost = jest.fn();
const mockGet = jest.fn();
jest.mock("@/services/api", () => ({ api: { post: (...a: any[]) => mockPost(...a), get: (...a: any[]) => mockGet(...a) } }));

import {
  deleteQueued, enqueue, listOutbox, queueSave, recoverInterrupted, syncConflicts, syncOutbox, unsentCount, updateQueued,
} from "@/offline/outbox";

const U = "lo1";
const noSignal = () => Object.assign(new Error("Network Error"), { isAxiosError: true });
const row = (id: string) => mockDb.raw.prepare("SELECT * FROM outbox WHERE request_id = ?").get(id) as any;
const save = (id: string, extra: any = {}) =>
  enqueue({ requestId: id, userId: U, kind: "collection", endpoint: "/v2/x", payload: { id }, groupId: "g1", entryDate: "2026-12-14", ...extra });

beforeEach(() => {
  mockDb = makeFakeDb();
  mockPost.mockReset();
  mockGet.mockReset();
});

describe("edit and delete before sync", () => {
  it("a never-sent save can be edited and deleted", async () => {
    await save("r1");
    expect(await updateQueued("r1", { id: "r1", amount: 50 })).toBe(true);
    expect(JSON.parse(row("r1").payload).amount).toBe(50);
    expect(await deleteQueued("r1")).toBe(true);
    expect(row("r1")).toBeUndefined();
  });
  it("NEGATIVE: once a send was tried, edit and delete are refused (LMS may already hold it)", async () => {
    await save("r1", { triedOnline: true });
    expect(await updateQueued("r1", { x: 1 })).toBe(false);
    expect(await deleteQueued("r1")).toBe(false);
    expect(row("r1")).toBeDefined();
  });
  it("NEGATIVE: a refused (conflict) save cannot be edited", async () => {
    await save("r1");
    mockDb.raw.prepare("UPDATE outbox SET status='conflict' WHERE request_id='r1'").run();
    expect(await updateQueued("r1", { x: 1 })).toBe(false);
  });
});

describe("queueSave", () => {
  it("saving the same group and day again replaces the queued one and keeps its request id", async () => {
    const a = await queueSave({ requestId: "r1", userId: U, kind: "collection", endpoint: "/e", payload: { v: 1 }, groupId: "g1", entryDate: "d", replaceSameGroup: true });
    const b = await queueSave({ requestId: "r2", userId: U, kind: "collection", endpoint: "/e", payload: { v: 2 }, groupId: "g1", entryDate: "d", replaceSameGroup: true });
    expect([a, b]).toEqual(["r1", "r1"]);
    expect(await unsentCount(U)).toBe(1);
    expect(JSON.parse(row("r1").payload).v).toBe(2);
  });
  it("NEGATIVE: replacing a save that was already tried online throws", async () => {
    await queueSave({ requestId: "r1", userId: U, kind: "collection", endpoint: "/e", payload: {}, groupId: "g1", entryDate: "d", triedOnline: true });
    await expect(queueSave({ requestId: "r2", userId: U, kind: "collection", endpoint: "/e", payload: {}, groupId: "g1", entryDate: "d", replaceSameGroup: true }))
      .rejects.toThrow(/revert/);
  });
  it("the same tap twice keeps one entry", async () => {
    await queueSave({ requestId: "r1", userId: U, kind: "withdrawal", endpoint: "/e", payload: {} });
    await queueSave({ requestId: "r1", userId: U, kind: "withdrawal", endpoint: "/e", payload: {} });
    expect(await unsentCount(U)).toBe(1);
  });
  it("other users' saves are not counted or listed", async () => {
    await save("r1");
    await enqueue({ requestId: "r9", userId: "lo2", kind: "collection", endpoint: "/e", payload: {} });
    expect(await unsentCount(U)).toBe(1);
    expect((await listOutbox(U)).map((i) => i.request_id)).toEqual(["r1"]);
  });
});

describe("syncOutbox", () => {
  it("sends oldest first with the same request id and offline headers", async () => {
    await save("r1");
    await save("r2");
    mockPost.mockResolvedValue({ status: 200, data: { success: true } });
    const out = await syncOutbox(U);
    expect(out).toEqual({ sent: 2, conflicts: 0, stoppedOffline: false });
    expect(mockPost.mock.calls.map((c) => c[2].headers["X-Request-Id"])).toEqual(["r1", "r2"]);
    expect(mockPost.mock.calls[0][2].headers["X-Offline"]).toBe("1");
    expect(row("r1").status).toBe("done");
    expect(await unsentCount(U)).toBe(0);
  });
  it("NEGATIVE: no signal stops the run and keeps everything queued with the same id", async () => {
    await save("r1");
    await save("r2");
    mockPost.mockRejectedValueOnce(noSignal());
    const out = await syncOutbox(U);
    expect(out.stoppedOffline).toBe(true);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(row("r1").status).toBe("queued");
    expect(row("r1").attempts).toBe(1);
    expect(row("r2").attempts).toBe(0);
  });
  it("NEGATIVE: a refusal becomes a conflict with LMS's message, and the run goes on", async () => {
    await save("r1");
    await save("r2");
    mockPost
      .mockResolvedValueOnce({ status: 200, data: { success: false, message: "Group already closed." } })
      .mockResolvedValueOnce({ status: 200, data: { success: true } });
    const out = await syncOutbox(U);
    expect(out).toEqual({ sent: 1, conflicts: 1, stoppedOffline: false });
    expect(row("r1").status).toBe("conflict");
    expect(row("r1").last_error).toBe("Group already closed.");
  });
  it("NEGATIVE: an HTTP error status is a conflict too", async () => {
    await save("r1");
    mockPost.mockResolvedValueOnce({ status: 500, data: {} });
    await syncOutbox(U);
    expect(row("r1").last_error).toBe("LMS answered 500");
  });
  it("NEGATIVE: a batch answer with one failed item is a conflict (CI offline-sync)", async () => {
    await save("r1", { kind: "ci" });
    mockPost.mockResolvedValueOnce({ status: 200, data: { success: true, results: [{ success: false, error: "Already claimed" }] } });
    await syncOutbox(U);
    expect(row("r1").status).toBe("conflict");
    expect(row("r1").last_error).toBe("Already claimed");
  });
  it("409 still processing stays queued (not a conflict)", async () => {
    await save("r1");
    mockPost.mockResolvedValueOnce({ status: 409, data: { message: "Request is still processing" } });
    const out = await syncOutbox(U);
    expect(out.conflicts).toBe(0);
    expect(row("r1").status).toBe("queued");
  });
  it("a replayed answer counts as sent", async () => {
    await save("r1");
    mockPost.mockResolvedValueOnce({ status: 200, data: { success: true, replayed: true } });
    expect((await syncOutbox(U)).sent).toBe(1);
  });
  it("two syncs at once share one run (no double send)", async () => {
    await save("r1");
    mockPost.mockResolvedValue({ status: 200, data: { success: true } });
    await Promise.all([syncOutbox(U), syncOutbox(U)]);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
  it("an app killed mid-send is resent after recovery", async () => {
    await save("r1");
    mockDb.raw.prepare("UPDATE outbox SET status='sending', attempts=1").run();
    await recoverInterrupted();
    mockPost.mockResolvedValue({ status: 200, data: { success: true } });
    expect((await syncOutbox(U)).sent).toBe(1);
  });
});

describe("syncConflicts", () => {
  it("reports refused saves to the BM and drops the ones the BM resolved", async () => {
    await save("r1");
    await save("r2");
    mockDb.raw.prepare("UPDATE outbox SET status='conflict', last_error='Closed'").run();
    mockPost.mockResolvedValue({ data: { success: true } });
    mockGet.mockResolvedValue({ data: { conflicts: [{ request_id: "r1" }] } });
    await syncConflicts(U);
    const body = mockPost.mock.calls[0][1];
    expect(body.action).toBe("report");
    expect(body.items.map((i: any) => i.requestId)).toEqual(["r1", "r2"]);
    expect(body.items[0].message).toBe("Closed");
    expect(row("r1")).toBeUndefined();
    expect(row("r2").status).toBe("conflict");
  });
  it("nothing refused means no call", async () => {
    await syncConflicts(U);
    expect(mockPost).not.toHaveBeenCalled();
  });
  it("NEGATIVE: a resolved id never deletes a queued (unsent) save", async () => {
    await save("r1");
    await save("r2");
    mockDb.raw.prepare("UPDATE outbox SET status='conflict' WHERE request_id='r2'").run();
    mockPost.mockResolvedValue({ data: {} });
    mockGet.mockResolvedValue({ data: { conflicts: [{ request_id: "r1" }] } });
    await syncConflicts(U);
    expect(row("r1").status).toBe("queued");
  });
});
