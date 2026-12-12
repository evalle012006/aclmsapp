import { Text } from "@/components/AppText";
import { EmptyState } from "@/components/StatusViews";
import { BigButton, Card, Pill } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { deleteQueued, listOutbox, type OutboxItem } from "@/offline/outbox";
import { useOffline } from "@/offline/useOffline";
import { Stack } from "expo-router";
import moment from "moment";
import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, View } from "react-native";

// Unsent entries: saves made without signal, waiting to go to LMS. A refused one is a
// conflict for the Branch Manager (Donie); the LO only sees "needs BM".
export default function OutboxScreen() {
  const { user } = useAuth();
  const { online, available, sendNow, refresh } = useOffline();
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setItems(await listOutbox(user._id));
    } catch {
      setItems([]);
    }
    await refresh();
  }, [user, refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    setBusy(true);
    try {
      const r = await sendNow();
      if (r?.stoppedOffline) Alert.alert("No signal", "Some entries are still waiting. They will be sent when signal returns.");
    } finally {
      setBusy(false);
      await load();
    }
  };

  const remove = (it: OutboxItem) =>
    Alert.alert("Delete this entry?", "It has not been sent, so nothing reaches LMS.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => { await deleteQueued(it.request_id); await load(); } },
    ]);

  return (
    <View className="flex-1 bg-gray-50">
      <Stack.Screen options={{ title: "Unsent entries" }} />
      <FlatList
        data={items}
        keyExtractor={(it) => it.request_id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListHeaderComponent={
          <View className="gap-3 mb-2">
            {available === false ? (
              <Card><Text className="text-amber-800 text-base">This build cannot encrypt offline data, so offline mode is off. Use a dev or release build, not Expo Go.</Text></Card>
            ) : null}
            <BigButton label={online === false ? "No signal" : "Send now"} icon="cloud-upload-outline" loading={busy} disabled={busy || online === false || items.length === 0} onPress={() => void send()} />
          </View>
        }
        ListEmptyComponent={<EmptyState message="Everything has been sent." />}
        renderItem={({ item }) => (
          <Card>
            <View className="flex-row justify-between items-center">
              <Text className="text-gray-900 text-base font-semibold flex-1">{item.label ?? item.kind}</Text>
              <Pill
                label={item.status === "conflict" ? "Needs BM" : item.status === "sending" ? "Sending" : "Waiting"}
                tone={item.status === "conflict" ? "bad" : "warn"}
              />
            </View>
            <Text className="text-gray-600 text-base">Entered {moment(item.entered_at).format("MMM D, h:mm A")}</Text>
            {item.last_error ? <Text className="text-gray-700 text-base mt-1">{item.last_error}</Text> : null}
            {item.status === "queued" && item.attempts === 0 ? (
              <View className="mt-2"><BigButton label="Delete" variant="secondary" icon="trash-outline" onPress={() => remove(item)} /></View>
            ) : null}
          </Card>
        )}
      />
    </View>
  );
}
