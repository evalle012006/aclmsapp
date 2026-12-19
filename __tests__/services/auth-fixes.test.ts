const mockStore: Record<string, string | null> = {};
jest.mock("@/services/auth-storage", () => ({
  getToken: async () => mockStore.token ?? null,
  getRefreshToken: async () => mockStore.refresh ?? null,
  setAccessToken: async (t: string) => { mockStore.token = t; },
  setRefreshToken: async (t: string) => { mockStore.refresh = t; },
  clearToken: async () => { mockStore.token = null; mockStore.refresh = null; },
}));
jest.mock("expo-constants", () => ({ expoConfig: { version: "1", extra: { apiBaseUrl: "http://x" } } }));
jest.mock("expo-device", () => ({ deviceName: "Test phone", modelName: "T" }));
const mockCreate = jest.fn();
jest.mock("react-native-passkeys", () => ({ create: (...a: any[]) => mockCreate(...a), get: jest.fn(), isSupported: () => true }));

import { api, consumeSignOutReason, onUnauthorized, performRefresh, refreshClient } from "@/services/api";
import { addPasskey, PasswordRequired, PasskeyCancelled } from "@/services/passkey";

// Fake transport: each test sets handlers keyed by "METHOD url".
type H = (cfg: any) => { status: number; data: any };
let handlers: Record<string, H>;
let calls: any[];
const adapter = async (cfg: any) => {
  calls.push(cfg);
  const h = handlers[`${cfg.method.toUpperCase()} ${cfg.url}`];
  if (!h) throw new Error(`no handler ${cfg.method} ${cfg.url}`);
  const { status, data } = h(cfg);
  const res = { status, data, headers: {}, config: cfg, statusText: "" };
  if (status >= 400) throw Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: res, config: cfg });
  return res;
};

beforeEach(() => {
  handlers = {};
  calls = [];
  for (const k of Object.keys(mockStore)) delete mockStore[k];
  api.defaults.adapter = adapter as any;
  refreshClient.defaults.adapter = adapter as any;
  mockCreate.mockReset();
  consumeSignOutReason();
});

const body = (c: any) => (typeof c.data === "string" ? JSON.parse(c.data) : c.data);

describe("refresh: PASSWORD_CHANGE_REQUIRED", () => {
  // refreshClient (the bare instance for refresh) uses the same fake adapter.
  const useRefresh = (h: H) => { handlers["POST /mobile/staff/auth/refresh"] = h; };

  it("a good refresh stores the new tokens", async () => {
    mockStore.refresh = "r1";
    useRefresh(() => ({ status: 200, data: { success: true, token: "a2", refreshToken: "r2" } }));
    const res = await performRefreshVia();
    expect(res).toEqual({ token: "a2" });
    expect(mockStore).toMatchObject({ token: "a2", refresh: "r2" });
  });
  it("NEGATIVE: 401 PASSWORD_CHANGE_REQUIRED gives no token and the password reason", async () => {
    mockStore.refresh = "r1";
    useRefresh(() => ({ status: 401, data: { success: false, code: "PASSWORD_CHANGE_REQUIRED" } }));
    expect(await performRefreshVia()).toEqual({ token: null, reason: "password_change_required" });
    expect(mockStore.token).toBeUndefined();
  });
  it("NEGATIVE: a revoked refresh token (after a password change) is an ordinary expiry", async () => {
    mockStore.refresh = "r1";
    useRefresh(() => ({ status: 401, data: { success: false, message: "Invalid refresh token" } }));
    expect(await performRefreshVia()).toEqual({ token: null, reason: "expired" });
  });
  it("NEGATIVE: no refresh token stored", async () => {
    expect(await performRefreshVia()).toEqual({ token: null, reason: "expired" });
  });

  it("a 401 on a call with PASSWORD_CHANGE_REQUIRED signs out and tells the sign-in screen why", async () => {
    mockStore.token = "a1"; mockStore.refresh = "r1";
    useRefresh(() => ({ status: 401, data: { success: false, code: "PASSWORD_CHANGE_REQUIRED" } }));
    handlers["GET /v2/x"] = () => ({ status: 401, data: {} });
    const listener = jest.fn();
    onUnauthorized(listener);
    await expect(api.get("/v2/x")).rejects.toBeTruthy();
    expect(listener).toHaveBeenCalledWith("password_change_required");
    expect(mockStore.token).toBeNull();
    expect(mockStore.refresh).toBeNull();
    expect(consumeSignOutReason()).toBe("password_change_required");
    expect(consumeSignOutReason()).toBeNull(); // read once
  });
  it("after a password change the old refresh token fails, so the app signs out (sign in again)", async () => {
    mockStore.token = "a1"; mockStore.refresh = "revoked";
    useRefresh(() => ({ status: 401, data: { success: false } }));
    handlers["GET /v2/x"] = () => ({ status: 401, data: {} });
    const listener = jest.fn();
    onUnauthorized(listener);
    await expect(api.get("/v2/x")).rejects.toBeTruthy();
    expect(listener).toHaveBeenCalledWith("expired");
    expect(mockStore.refresh).toBeNull();
  });
  it("an expired access token is renewed and the call retried once", async () => {
    mockStore.token = "a1"; mockStore.refresh = "r1";
    useRefresh(() => ({ status: 200, data: { success: true, token: "a2", refreshToken: "r2" } }));
    handlers["GET /v2/x"] = (c) => (c.headers.Authorization === "Bearer a2" ? { status: 200, data: { ok: 1 } } : { status: 401, data: {} });
    const listener = jest.fn();
    onUnauthorized(listener);
    expect((await api.get("/v2/x")).data).toEqual({ ok: 1 });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("passkey register sends the current password", () => {
  const start = () => { handlers["GET /mobile/staff/passkey/register"] = () => ({ status: 200, data: { success: true, options: { o: 1 }, challengeToken: "ct" } }); };

  it("sends password with the credential", async () => {
    start();
    mockCreate.mockResolvedValue({ id: "cred" });
    handlers["POST /mobile/staff/passkey/register"] = () => ({ status: 200, data: { success: true } });
    await addPasskey("secret");
    const post = calls.find((c) => c.method === "post");
    expect(body(post)).toEqual({ credential: { id: "cred" }, challengeToken: "ct", deviceName: "Test phone", password: "secret" });
  });
  it("NEGATIVE: no password: refused before any call", async () => {
    await expect(addPasskey("")).rejects.toBeInstanceOf(PasswordRequired);
    expect(calls).toHaveLength(0);
  });
  it("NEGATIVE: wrong password shows lms's message, and is sent only once (no refresh and retry)", async () => {
    start();
    mockStore.refresh = "r1";
    mockCreate.mockResolvedValue({ id: "cred" });
    handlers["POST /mobile/staff/auth/refresh"] = () => ({ status: 200, data: { success: true, token: "a2", refreshToken: "r2" } });
    handlers["POST /mobile/staff/passkey/register"] = () => ({ status: 401, data: { success: false, message: "Incorrect password. 4 tries left." } });
    const listener = jest.fn();
    onUnauthorized(listener);
    await expect(addPasskey("bad")).rejects.toThrow("Incorrect password. 4 tries left.");
    expect(calls.filter((c) => c.url === "/mobile/staff/passkey/register" && c.method === "post")).toHaveLength(1);
    expect(calls.some((c) => c.url === "/mobile/staff/auth/refresh")).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(mockStore.refresh).toBe("r1"); // still signed in
  });
  it("NEGATIVE: locked account is refused with lms's message", async () => {
    start();
    mockCreate.mockResolvedValue({ id: "cred" });
    handlers["POST /mobile/staff/passkey/register"] = () => ({ status: 423, data: { success: false, message: "Account locked. Try again in 15 minutes." } });
    await expect(addPasskey("right")).rejects.toThrow("Account locked");
  });
  it("NEGATIVE: 200 with success false", async () => {
    start();
    mockCreate.mockResolvedValue({ id: "cred" });
    handlers["POST /mobile/staff/passkey/register"] = () => ({ status: 200, data: { success: false } });
    await expect(addPasskey("x")).rejects.toThrow("The passkey was not saved.");
  });
  it("NEGATIVE: cancelling the phone prompt sends nothing", async () => {
    start();
    mockCreate.mockResolvedValue(null);
    await expect(addPasskey("x")).rejects.toBeInstanceOf(PasskeyCancelled);
    expect(calls.some((c) => c.method === "post")).toBe(false);
  });
});

async function performRefreshVia() { return performRefresh(); }

describe("endSessionForReauth", () => {
  it("clears the tokens, signs out and tells sign-in the password was changed", async () => {
    const { endSessionForReauth } = require("@/services/api");
    mockStore.token = "a1"; mockStore.refresh = "r1";
    const listener = jest.fn();
    onUnauthorized(listener);
    await endSessionForReauth("password_changed");
    expect(mockStore.token).toBeNull();
    expect(mockStore.refresh).toBeNull();
    expect(listener).toHaveBeenCalledWith("password_changed");
    expect(consumeSignOutReason()).toBe("password_changed");
  });
});
