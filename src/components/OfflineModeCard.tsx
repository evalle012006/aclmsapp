import { Text } from "@/components/AppText";
import { Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { downloadForField } from "@/offline/download";
import { getOfflineMode, setOfflineMode, type OfflineModeState } from "@/offline/mode";
import { unsentCount } from "@/offline/outbox";
import { useOffline } from "@/offline/useOffline";
import { endOfflineMode, startOfflineMode } from "@/services/offline-lock";
import moment from "moment";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Switch, View } from "react-native";

// LO's offline switch. On (needs signal): lms locks all the LO's groups for the day, and the
// day's groups and sheets are downloaded. Off: unsent entries are sent first, then the lock ends.
export function OfflineModeCard() {
  const { user } = useAuth();
  const { online, available, sendNow } = useOffline();
  const [state, setState] = useState<OfflineModeState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void getOfflineMode().then(setState);
  }, []);

  if (!user || user.role?.rep !== 4 || available === false) return null;

  const turnOn = async () => {
    if (online === false) {
      Alert.alert("No signal", "Turn offline mode on before you leave signal: it downloads your groups.");
      return;
    }
    setBusy("Turning on...");
    try {
      const { lock, calamity } = await startOfflineMode();
      setBusy("Downloading your groups...");
      const r = await downloadForField(user, (d, t) => setBusy(`Downloading groups ${d} of ${t}...`));
      const next: OfflineModeState = {
        lockId: lock._id, businessDate: lock.business_date, expiresAt: lock.expires_at,
        calamity: !!calamity, downloadedAt: new Date().toISOString(),
      };
      await setOfflineMode(next);
      setState(next);
      Alert.alert("Offline mode on", `${r.groups} groups downloaded. Other entries for your groups (web, QR) are blocked until you turn this off.`);
    } catch (e: any) {
      Alert.alert("Offline mode not turned on", e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const turnOff = async () => {
    setBusy("Sending your entries...");
    try {
      await sendNow();
      const n = await unsentCount(user._id);
      if (n > 0) {
        Alert.alert("Entries still unsent", `${n} ${n === 1 ? "entry is" : "entries are"} not sent yet (no signal, or needs the Branch Manager). Offline mode stays on.`);
        return;
      }
      await endOfflineMode(0);
      await setOfflineMode(null);
      setState(null);
      Alert.alert("Offline mode off", "Everything was sent. Your groups are unlocked.");
    } catch (e: any) {
      Alert.alert("Offline mode still on", e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-gray-900 text-lg font-bold">Offline mode</Text>
          <Text className="text-gray-600 text-base">
            {state
              ? `On until ${moment(state.expiresAt).format("MMM D, h:mm A")}${state.calamity ? " (branch offline)" : ""}. Downloaded ${state.downloadedAt ? moment(state.downloadedAt).format("h:mm A") : "-"}.`
              : "For field work with weak or no signal."}
          </Text>
        </View>
        {busy ? <ActivityIndicator /> : (
          <Switch value={!!state} onValueChange={(v) => void (v ? turnOn() : turnOff())} accessibilityLabel="Offline mode" />
        )}
      </View>
      {busy ? <Text className="text-gray-700 text-base mt-2">{busy}</Text> : null}
    </Card>
  );
}
