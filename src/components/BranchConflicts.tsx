import { Text } from "@/components/AppText";
import { BigButton, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { api, getErrorMessage } from "@/services/api";
import moment from "moment";
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";

// BM: offline saves LMS refused when the phone sent them. Nothing was posted for these. The BM
// decides: discard it, or mark it re-entered after entering it again (online, as a new save).
export function BranchConflicts() {
  const { user } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const isBm = user?.role?.rep === 3;

  const load = useCallback(async () => {
    if (!isBm) return;
    const { data } = await api.get("/v2/offline-conflicts", { params: { branchId: user?.designatedBranchId } }).catch(() => ({ data: null }));
    setRows(data?.conflicts ?? []);
  }, [isBm, user?.designatedBranchId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isBm || rows.length === 0) return null;

  const resolve = (r: any, resolution: "discarded" | "re-entered") =>
    Alert.alert(resolution === "discarded" ? "Discard this entry?" : "Mark as re-entered?",
      resolution === "discarded" ? "Nothing was posted for it. The LO's phone will drop its copy." : "Only after you entered it again yourself. The LO's phone will drop its copy.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes",
          onPress: async () => {
            try {
              const { data } = await api.post("/v2/offline-conflicts", { action: "resolve", requestId: r.request_id, resolution });
              if (!data?.success) throw new Error(data?.message ?? "Not saved.");
              await load();
            } catch (e) {
              Alert.alert("Not saved", getErrorMessage(e));
            }
          },
        },
      ]);

  return (
    <Card className="border border-red-300">
      <Text className="text-gray-900 text-lg font-bold">Refused offline entries</Text>
      <Text className="text-gray-600 text-base mb-2">LMS refused these when the phone sent them. Nothing was posted for them.</Text>
      {rows.map((r) => (
        <View key={r.request_id} className="py-2 border-t border-gray-100">
          <Text className="text-gray-900 text-base font-semibold">{r.label ?? r.kind}</Text>
          <Text className="text-gray-600 text-base">{r.loName} · entered {r.entered_at ? moment(r.entered_at).format("MMM D, h:mm A") : "-"}</Text>
          {r.message ? <Text className="text-red-800 text-base">{r.message}</Text> : null}
          <View className="flex-row gap-2 mt-2">
            <View className="flex-1"><BigButton label="Discard" variant="secondary" onPress={() => resolve(r, "discarded")} /></View>
            <View className="flex-1"><BigButton label="Re-entered" variant="secondary" onPress={() => resolve(r, "re-entered")} /></View>
          </View>
        </View>
      ))}
    </Card>
  );
}
