import { Text } from "@/components/AppText";
import { BigButton, Card } from "@/components/ui";
import { getErrorMessage } from "@/services/api";
import { addPasskey, listPasskeys, PasskeyCancelled, passkeysSupported, removePasskey } from "@/services/passkey";
import moment from "moment";
import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";

// Profile: passkeys for signing in without the password.
export function PasskeyCard() {
  const [keys, setKeys] = useState<Awaited<ReturnType<typeof listPasskeys>>>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => listPasskeys().then(setKeys).catch(() => undefined), []);
  useEffect(() => { void load(); }, [load]);
  if (!passkeysSupported()) return null;

  const add = async () => {
    setBusy(true);
    try {
      await addPasskey();
      Alert.alert("Passkey added", "Next time, tap Sign in with passkey.");
      await load();
    } catch (e) {
      if (!(e instanceof PasskeyCancelled)) Alert.alert("Not added", e instanceof Error && e.message ? e.message : getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = (id: string) =>
    Alert.alert("Remove this passkey?", "It can no longer be used to sign in.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => removePasskey(id).then(load).catch((e) => Alert.alert("Not removed", getErrorMessage(e))) },
    ]);

  return (
    <Card>
      <Text className="text-gray-900 text-lg font-bold mb-1">Passkeys</Text>
      <Text className="text-gray-600 text-base mb-3">Sign in with your fingerprint, face or screen lock instead of the password.</Text>
      {keys.map((k) => (
        <View key={k._id} className="flex-row items-center justify-between py-2 border-t border-gray-100">
          <View className="flex-1">
            <Text className="text-gray-900 text-base">{k.device_name ?? "Phone"}</Text>
            <Text className="text-gray-500 text-sm">{`Added ${moment(k.created_at).format("MMM D, YYYY")}${k.last_used_at ? ` · used ${moment(k.last_used_at).fromNow()}` : ""}`}</Text>
          </View>
          <BigButton label="Remove" variant="secondary" onPress={() => remove(k._id)} />
        </View>
      ))}
      <View className="mt-2"><BigButton label="Add a passkey" icon="key-outline" loading={busy} onPress={add} /></View>
    </Card>
  );
}
