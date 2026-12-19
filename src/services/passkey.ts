import * as Device from "expo-device";
import * as Passkeys from "react-native-passkeys";
import type { StaffLoginResponse } from "@/types/api";
import { api } from "./api";

// Staff app passkeys (lms /mobile/staff/passkey/*): sign in with the phone's fingerprint, face
// or screen lock instead of the password. The private key never leaves the phone, and the
// passkey only works for the LMS domain, so it cannot be phished. lms checks the same account
// rules as the password login (active, not locked, no forced password change).

const deviceName = () => Device.deviceName ?? Device.modelName ?? null;

export const passkeysSupported = () => {
  try { return Passkeys.isSupported(); } catch { return false; }
};

export class PasskeyCancelled extends Error {
  constructor() { super("Cancelled."); }
}

export class PasswordRequired extends Error {
  constructor() { super("Enter your current password."); }
}

/** Signed in: add a passkey for this phone. lms requires the current password (`password`);
 *  wrong tries count toward the same 5-try, 15-minute lockout as the web login. */
export async function addPasskey(password: string): Promise<void> {
  if (!password) throw new PasswordRequired();
  const { data } = await api.get("/mobile/staff/passkey/register");
  if (!data?.success) throw new Error(data?.message ?? "Could not start.");
  const credential = await Passkeys.create(data.options);
  if (!credential) throw new PasskeyCancelled();
  let done: any;
  try {
    // skipAuthRefresh: a 401 here is a wrong password; do not refresh and resend it.
    ({ data: done } = await api.post(
      "/mobile/staff/passkey/register",
      { credential, challengeToken: data.challengeToken, deviceName: deviceName(), password },
      { skipAuthRefresh: true } as any,
    ));
  } catch (e: any) {
    if (e?.response?.data?.message) throw new Error(e.response.data.message);
    throw e;
  }
  if (!done?.success) throw new Error(done?.message ?? "The passkey was not saved.");
}

/** Signed out: sign in with a passkey. Same answer shape as the password login. */
export async function loginWithPasskey(): Promise<StaffLoginResponse> {
  const { data } = await api.get("/mobile/staff/passkey/login");
  if (!data?.success) throw new Error(data?.message ?? "Could not start.");
  const credential = await Passkeys.get(data.options);
  if (!credential) throw new PasskeyCancelled();
  try {
    const { data: res } = await api.post<StaffLoginResponse>("/mobile/staff/passkey/login", { credential, challengeToken: data.challengeToken, deviceName: deviceName() });
    return res;
  } catch (e: any) {
    if (e?.response?.data) return e.response.data as StaffLoginResponse; // a refusal is an answer
    throw e;
  }
}

export async function listPasskeys(): Promise<{ _id: string; device_name: string | null; created_at: string; last_used_at: string | null }[]> {
  const { data } = await api.get("/mobile/staff/passkey");
  return data?.passkeys ?? [];
}

export async function removePasskey(id: string) {
  const { data } = await api.post("/mobile/staff/passkey", { action: "remove", id });
  if (!data?.success) throw new Error(data?.message ?? "Not removed.");
}
