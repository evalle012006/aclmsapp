import { api } from "@/services/api";
import * as Device from "expo-device";

// lms /v2/offline-lock (LO-day lock). See lms lib/offline-lock.js.
const post = async (body: any) => (await api.post("/v2/offline-lock", body, { timeout: 20000 })).data;

export async function startOfflineMode() {
  const d = await post({ action: "start", deviceName: Device.deviceName ?? Device.modelName ?? null });
  if (!d?.success) throw new Error(d?.message ?? "Offline mode could not be turned on.");
  return d as { lock: any; calamity?: boolean };
}
export async function endOfflineMode(unsentCount: number) {
  const d = await post({ action: "end", unsentCount });
  if (!d?.success) throw new Error(d?.message ?? "Offline mode could not be turned off.");
}
export async function reportUnsent(unsentCount: number) {
  await post({ action: "report", unsentCount }).catch(() => undefined);
}
export async function getMyOfflineLock(): Promise<any | null> {
  const { data } = await api.get("/v2/offline-lock", { timeout: 15000 });
  return data?.locks?.[0] ?? null;
}
export async function getBranchOfflineLocks(branchId?: string): Promise<any[]> {
  const { data } = await api.get("/v2/offline-lock", { params: { branchId }, timeout: 15000 });
  return data?.locks ?? [];
}
export async function releaseOfflineLock(loId: string, reason: string) {
  const d = await post({ action: "release", loId, reason });
  if (!d?.success) throw new Error(d?.message ?? "The lock could not be released.");
}
