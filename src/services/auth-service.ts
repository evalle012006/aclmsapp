import type { StaffLoginResponse } from "@/types/api";
import { api } from "./api";

// ASSUMPTION: uses the web app's staff login (/api/v2/authenticate) until the
// proposed /api/mobile/staff/auth/login (with refresh tokens) exists in lms.
// That endpoint returns a 4-hour token and no refresh token.
export async function loginStaff(params: { email: string; password: string }): Promise<StaffLoginResponse> {
  const { data } = await api.post<StaffLoginResponse>("/v2/authenticate", {
    username: params.email.trim(),
    password: params.password,
  });
  return data;
}

// Best-effort server-side revoke once the staff refresh endpoint exists.
export async function logout(refreshToken: string | null): Promise<void> {
  if (!refreshToken) return;
  try {
    await api.post("/mobile/staff/auth/logout", { refreshToken });
  } catch {
    // Sign-out proceeds locally regardless.
  }
}
