import { useAuth } from "@/context/AuthContext";
import NetInfo from "@react-native-community/netinfo";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { OfflineUnavailable } from "./db";
import { reportUnsent } from "@/services/offline-lock";
import { getOfflineMode } from "./mode";
import { recoverInterrupted, syncConflicts, syncOutbox, unsentCount, type SyncResult } from "./outbox";

// Sync triggers: signal comes back, app comes to the foreground, or "Send now".
// Background tasks are not relied on (Android minimum 15 min, iOS runs them when it likes).
export function useOffline() {
  const { user } = useAuth();
  const [online, setOnline] = useState<boolean | null>(null);
  const [unsent, setUnsent] = useState(0);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [last, setLast] = useState<SyncResult | null>(null);
  const userId = user?._id;
  const started = useRef(false);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      setUnsent(await unsentCount(userId));
      setAvailable(true);
    } catch (e) {
      if (e instanceof OfflineUnavailable) setAvailable(false);
    }
  }, [userId]);

  const sendNow = useCallback(async () => {
    if (!userId || available === false) return null;
    const r = await syncOutbox(userId);
    setLast(r);
    await refresh();
    // Branch closing block: lms keeps the last count this phone reported.
    if (!r.stoppedOffline) {
      await syncConflicts(userId).catch(() => undefined);
      await refresh();
      if (await getOfflineMode()) void reportUnsent(await unsentCount(userId).catch(() => 0));
    }
    return r;
  }, [userId, available, refresh]);

  useEffect(() => {
    if (!userId || started.current) return;
    started.current = true;
    recoverInterrupted().then(refresh).catch(() => setAvailable(false));
  }, [userId, refresh]);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) => {
      const up = !!s.isConnected;
      setOnline(up);
      // "connected" is only a hint; a failed send just stays queued.
      if (up) void sendNow();
    });
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") void sendNow();
    });
    return () => { unsub(); sub.remove(); };
  }, [sendNow]);

  return { online, unsent, available, last, sendNow, refresh };
}
