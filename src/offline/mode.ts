import { getMeta, setMeta } from "./db";

// The LO's offline switch (Donie): on = lms holds the LO-day lock, every save goes to the
// outbox first and is sent when there is signal. Kept on the phone so it survives restarts.
export interface OfflineModeState { lockId: string; businessDate: string; expiresAt: string; calamity: boolean; downloadedAt: string | null }

export async function getOfflineMode(): Promise<OfflineModeState | null> {
  try {
    const v = await getMeta("offline_mode");
    if (!v) return null;
    const s = JSON.parse(v) as OfflineModeState;
    return new Date(s.expiresAt).getTime() > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export async function setOfflineMode(s: OfflineModeState | null) {
  await setMeta("offline_mode", s ? JSON.stringify(s) : "");
}
