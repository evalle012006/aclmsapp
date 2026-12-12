import { makeFakeDb } from "./fakeDb";

let mockDb: any;
jest.mock("@/offline/db", () => ({ getDb: async () => { if (!mockDb) throw new Error("no store"); return mockDb; } }));
import { getSnap, isNoAnswer, readThrough } from "@/offline/snapshot";

const noSignal = () => Object.assign(new Error("timeout"), { isAxiosError: true });
const refused = () => Object.assign(new Error("403"), { isAxiosError: true, response: { status: 403 } });
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { mockDb = makeFakeDb(); });

it("isNoAnswer only for axios errors without a response", () => {
  expect(isNoAnswer(noSignal())).toBe(true);
  expect(isNoAnswer(refused())).toBe(false);
  expect(isNoAnswer(new Error("x"))).toBe(false);
});

it("online answer is returned and kept on the phone", async () => {
  const r = await readThrough("k", async () => ({ a: 1 }));
  expect(r.fromPhone).toBe(false);
  await flush();
  expect((await getSnap("k"))?.value).toEqual({ a: 1 });
});

it("no signal falls back to the phone's copy", async () => {
  await readThrough("k", async () => ({ a: 1 }));
  await flush();
  const r = await readThrough("k", async () => { throw noSignal(); });
  expect(r).toMatchObject({ value: { a: 1 }, fromPhone: true });
});

it("NEGATIVE: a refusal from LMS is never hidden by the phone's copy", async () => {
  await readThrough("k", async () => ({ a: 1 }));
  await flush();
  await expect(readThrough("k", async () => { throw refused(); })).rejects.toThrow("403");
});

it("NEGATIVE: no signal and no copy rethrows", async () => {
  await expect(readThrough("missing", async () => { throw noSignal(); })).rejects.toThrow("timeout");
});

it("without an offline store (Expo Go) reads still work online", async () => {
  mockDb = null;
  expect((await readThrough("k", async () => 5)).value).toBe(5);
});
