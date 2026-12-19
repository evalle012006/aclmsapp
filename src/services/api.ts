import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { getToken, getRefreshToken, setAccessToken, setRefreshToken, clearToken } from "./auth-storage";

// EXPO_PUBLIC_API_BASE_URL (e.g. in .env.local) overrides app.json for local testing.
const baseURL = (process.env.EXPO_PUBLIC_API_BASE_URL || Constants.expoConfig?.extra?.apiBaseUrl) as string;

export const api = axios.create({
  baseURL,
  timeout: 15000,
});

// A separate, bare instance for the refresh call itself — it must NOT carry
// the request/response interceptors below, or a failed refresh would trigger
// another refresh attempt on itself.
export const refreshClient = axios.create({ baseURL, timeout: 15000 });

// Marks every call as coming from this app, so lms audit logs tell app entries from web ones.
const CLIENT_HEADERS = {
  "X-Client-App": "aclmsapp",
  "X-Client-Version": Constants.expoConfig?.version ?? "unknown",
  "X-Device-Name": (Device.deviceName ?? Device.modelName ?? "unknown").replace(/[^\x20-\x7E]/g, "?").slice(0, 100),
};

api.interceptors.request.use(async (config) => {
  for (const [k, v] of Object.entries(CLIENT_HEADERS)) config.headers[k] = v;
  const token = await getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Why the session ended, for the sign-in screen. PASSWORD_CHANGE_REQUIRED comes from lms refresh
// (401) when the password must be changed, or after a change revoked every refresh token.
export type SignOutReason = "expired" | "password_change_required" | "password_changed";
let lastSignOutReason: SignOutReason | null = null;
/** Read once by the sign-in screen, then cleared. */
export function consumeSignOutReason(): SignOutReason | null {
  const r = lastSignOutReason;
  lastSignOutReason = null;
  return r;
}

type UnauthorizedListener = (reason: SignOutReason) => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export function onUnauthorized(listener: UnauthorizedListener) {
  unauthorizedListener = listener;
}

/** End the session locally so the user signs in again (e.g. lms revoked every refresh token after a
 *  password change). Offline data is kept: the same staff signs back in and can still send it. */
export async function endSessionForReauth(reason: SignOutReason) {
  await clearToken();
  lastSignOutReason = reason;
  unauthorizedListener?.(reason);
}

// Concurrent requests can all hit 401 around the same moment (React Query
// fires several queries in parallel) — without this, each one would start
// its own refresh call and race to rotate the same refresh token, and the
// backend's rotation means only the first would succeed. One shared in-flight
// promise means every 401 waits on the same refresh instead of racing it.
export type RefreshResult = { token: string } | { token: null; reason: SignOutReason };
let refreshPromise: Promise<RefreshResult> | null = null;

export async function performRefresh(): Promise<RefreshResult> {
  const storedRefreshToken = await getRefreshToken();
  if (!storedRefreshToken) return { token: null, reason: "expired" };

  try {
    const { data } = await refreshClient.post("/mobile/staff/auth/refresh", { refreshToken: storedRefreshToken });
    if (data.success && data.token && data.refreshToken) {
      await setAccessToken(data.token);
      await setRefreshToken(data.refreshToken);
      return { token: data.token as string };
    }
    if (data?.code === "PASSWORD_CHANGE_REQUIRED") return { token: null, reason: "password_change_required" };
    return { token: null, reason: "expired" };
  } catch (e) {
    const res = (e as AxiosError<{ code?: string }>)?.response;
    if (res?.status === 401 && res.data?.code === "PASSWORD_CHANGE_REQUIRED") {
      return { token: null, reason: "password_change_required" };
    }
    return { token: null, reason: "expired" };
  }
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as (InternalAxiosRequestConfig & { _retried?: boolean; skipAuthRefresh?: boolean }) | undefined;

    // skipAuthRefresh: a 401 that means "wrong password", not "token expired" (passkey register).
    // Retrying would send the password twice and count two tries toward the lockout.
    if (error.response?.status === 401 && originalRequest && !originalRequest._retried && !originalRequest.skipAuthRefresh) {
      originalRequest._retried = true; // never retry the same request twice

      if (!refreshPromise) {
        refreshPromise = performRefresh().finally(() => {
          refreshPromise = null;
        });
      }

      const result = await refreshPromise;
      const newToken = result.token;

      if (newToken) {
        originalRequest.headers = originalRequest.headers ?? {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      }

      // Refresh itself failed (expired/revoked/reused refresh token) —
      // this is the actual "session is over" case, not just an expired
      // access token, so now we sign the user out for real.
      // PASSWORD_CHANGE_REQUIRED is handled the same way: go to sign-in, with its own message.
      await clearToken();
      const reason = result.token === null ? result.reason : "expired";
      lastSignOutReason = reason;
      unauthorizedListener?.(reason);
    }

    return Promise.reject(error);
  }
);

export function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined;
    if (data?.message) return data.message;
    if (error.code === "ECONNABORTED") return "Request timed out. Check your connection.";
    if (!error.response) return "Can't reach the server. Check your connection.";
  }
  return "Something went wrong. Please try again.";
}
