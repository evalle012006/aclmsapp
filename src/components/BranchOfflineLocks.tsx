import { Text } from "@/components/AppText";
import { BigButton, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { getBranchOfflineLocks, releaseOfflineLock } from "@/services/offline-lock";
import moment from "moment";
import { useCallback, useEffect, useState } from "react";
import { Alert, Modal, TextInput, View } from "react-native";

// BM view: loan officers working offline. Branch closing is blocked while any lock is on.
// Release (lost phone, LO cannot sync) needs a reason and is audited in lms.
export function BranchOfflineLocks() {
  const { user } = useAuth();
  const [locks, setLocks] = useState<any[]>([]);
  const [releasing, setReleasing] = useState<any | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const isBm = user?.role?.rep === 3;

  const load = useCallback(async () => {
    if (!isBm) return;
    setLocks(await getBranchOfflineLocks(user?.designatedBranchId).catch(() => []));
  }, [isBm, user?.designatedBranchId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isBm || locks.length === 0) return null;

  const release = async () => {
    setBusy(true);
    try {
      await releaseOfflineLock(releasing.lo_id, reason.trim());
      setReleasing(null);
      setReason("");
      await load();
    } catch (e: any) {
      Alert.alert("Not released", e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border border-amber-300">
      <Text className="text-gray-900 text-lg font-bold">Working offline</Text>
      <Text className="text-gray-600 text-base mb-2">Branch closing is blocked until each one syncs or you release the lock.</Text>
      {locks.map((l) => (
        <View key={l._id} className="py-2 border-t border-gray-100">
          <Text className="text-gray-900 text-base font-semibold">{l.loName ?? l.lo_id}</Text>
          <Text className="text-gray-600 text-base">
            Since {moment(l.started_at).format("h:mm A")} · {l.unsent_count} unsent{l.reported_at ? ` (reported ${moment(l.reported_at).format("h:mm A")})` : " (not reported yet)"}
          </Text>
          <View className="mt-2"><BigButton label="Release lock" variant="secondary" icon="lock-open-outline" onPress={() => setReleasing(l)} /></View>
        </View>
      ))}
      <Modal visible={!!releasing} transparent animationType="slide" onRequestClose={() => setReleasing(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl p-5 pb-10 gap-3">
            <Text className="text-gray-900 text-xl font-bold">Release offline lock</Text>
            <Text className="text-gray-700 text-base">Entries still on that phone may conflict with entries made after this. Reason (required):</Text>
            <TextInput value={reason} onChangeText={setReason} multiline className="border border-gray-300 rounded-xl p-3 min-h-[80px] text-base" />
            <BigButton label="Release" loading={busy} disabled={reason.trim().length < 5} onPress={() => void release()} />
            <BigButton label="Cancel" variant="secondary" disabled={busy} onPress={() => setReleasing(null)} />
          </View>
        </View>
      </Modal>
    </Card>
  );
}
