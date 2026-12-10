import * as Device from "expo-device";
import type { StaffLoginResponse } from "@/types/api";
import { api } from "./api";

// lms runs the same checks as the web login (lockout, leave block) and adds a
// rotating refresh token, so staff stay signed in past the 4-hour access token.
export async function loginStaff(params: { email: string; password: string }): Promise<StaffLoginResponse> {
  const { data } = await api.post<StaffLoginResponse>("/mobile/staff/auth/login", {
    username: params.email.trim(),
    password: params.password,
    deviceName: Device.deviceName ?? Device.modelName ?? null,
  });
  return data;
}

// Best-effort server-side revoke of the refresh token.
export async function logout(refreshToken: string | null): Promise<void> {
  if (!refreshToken) return;
  try {
    await api.post("/mobile/staff/auth/logout", { refreshToken });
  } catch {
    // Sign-out proceeds locally regardless.
  }
}
