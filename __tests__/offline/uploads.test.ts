import { makeFakeDb } from "./fakeDb";

let mockDb: ReturnType<typeof makeFakeDb>;
jest.mock("@/offline/db", () => ({ getDb: async () => mockDb }));
const mockPost = jest.fn();
jest.mock("@/services/api", () => ({ api: { post: (...a: any[]) => mockPost(...a), get: jest.fn() } }));
const mockUpload = jest.fn();
jest.mock("@/services/loans", () => ({ uploadPhoto: (...a: any[]) => mockUpload(...a) }));
const mockWrite = jest.fn(async () => undefined);
jest.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: jest.fn().mockImplementation((_d: string, name: string) => ({ uri: `file:///${name}`, write: mockWrite, delete: jest.fn() })),
}));

import { enqueue, syncOutbox } from "@/offline/outbox";
import { runUploads } from "@/offline/uploads";

const row = (id: string) => mockDb.raw.prepare("SELECT * FROM outbox WHERE request_id = ?").get(id) as any;
const loan = (uploads: any[]) =>
  enqueue({ requestId: "r1", userId: "lo1", kind: "loan", endpoint: "/v2/transactions/loans/save",
    payload: { fullName: "Ana", guarantorPhotoKey: null, guarantorIdPhotoKey: null, __uploads: uploads } });
const U1 = { field: "guarantorPhotoKey", origin: "guarantor-photos", uuid: "c1", base64: "AAA" };
const U2 = { field: "guarantorIdPhotoKey", origin: "guarantor-id-photos", uuid: "c1", base64: "BBB" };

beforeEach(() => { mockDb = makeFakeDb(); mockPost.mockReset(); mockUpload.mockReset(); mockWrite.mockClear(); });

it("runUploads fills each key and removes __uploads", async () => {
  const progress: any[] = [];
  const out = await runUploads({ a: 1, __uploads: [U1, U2] }, async (p) => { progress.push(p); }, async (u) => `key-${u.field}`);
  expect(out).toEqual({ a: 1, guarantorPhotoKey: "key-guarantorPhotoKey", guarantorIdPhotoKey: "key-guarantorIdPhotoKey" });
  expect(progress).toHaveLength(2);
});

it("sync uploads the photos first, then sends the save with their keys and without the photo data", async () => {
  await loan([U1, U2]);
  mockUpload.mockResolvedValueOnce("k-photo").mockResolvedValueOnce("k-id");
  mockPost.mockResolvedValue({ status: 200, data: { success: true, loan: { _id: "L1" } } });
  expect((await syncOutbox("lo1")).sent).toBe(1);
  const body = mockPost.mock.calls[0][1];
  expect(body.guarantorPhotoKey).toBe("k-photo");
  expect(body.guarantorIdPhotoKey).toBe("k-id");
  expect(body.__uploads).toBeUndefined();
  expect(mockWrite).toHaveBeenCalledWith("AAA", { encoding: "base64" });
});

it("NEGATIVE: second upload fails with no signal: the save is not sent, the first photo is not uploaded again", async () => {
  await loan([U1, U2]);
  mockUpload.mockResolvedValueOnce("k-photo").mockRejectedValueOnce(Object.assign(new Error("Network Error"), { isAxiosError: true }));
  const out = await syncOutbox("lo1");
  expect(out.stoppedOffline).toBe(true);
  expect(mockPost).not.toHaveBeenCalled();
  const kept = JSON.parse(row("r1").payload);
  expect(kept.guarantorPhotoKey).toBe("k-photo");
  expect(kept.__uploads.map((u: any) => u.field)).toEqual(["guarantorIdPhotoKey"]);
  expect(row("r1").status).toBe("queued");

  mockUpload.mockResolvedValueOnce("k-id");
  mockPost.mockResolvedValue({ status: 200, data: { success: true } });
  await syncOutbox("lo1");
  expect(mockUpload).toHaveBeenCalledTimes(3);
  expect(mockPost.mock.calls[0][1]).toMatchObject({ guarantorPhotoKey: "k-photo", guarantorIdPhotoKey: "k-id" });
});

it("items without photos are untouched (no upload call)", async () => {
  await enqueue({ requestId: "r2", userId: "lo1", kind: "collection", endpoint: "/e", payload: { x: 1 } });
  mockPost.mockResolvedValue({ status: 200, data: { success: true } });
  await syncOutbox("lo1");
  expect(mockUpload).not.toHaveBeenCalled();
  expect(mockPost.mock.calls[0][1]).toEqual({ x: 1 });
});
