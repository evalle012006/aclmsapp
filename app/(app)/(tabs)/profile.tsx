import { Text } from "@/components/AppText";
import { Avatar } from "@/components/Avatar";
import { PasskeyCard } from "@/components/PasskeyCard";
import { BigButton, Card, SettingRow } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { usePrefs, type TextSize } from "@/context/PreferencesContext";
import { getBiometricPreference, setBiometricPreference } from "@/services/auth-storage";
import { isBiometricAvailable, promptBiometric } from "@/services/biometric-service";
import { router, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, View } from "react-native";

const SIZES: { value: TextSize; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
  { value: "xlarge", label: "Extra large" },
];

function Row({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <View className="flex-row justify-between py-3 border-b border-gray-100">
      <Text className="text-base text-gray-600">{label}</Text>
      <Text className="text-base font-semibold text-gray-900">{value ?? "—"}</Text>
    </View>
  );
}

export default function ProfileScreen() {
  const { user, signOut } = useAuth();
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ");
  const { textSize, setTextSize } = usePrefs();
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioOn, setBioOn] = useState(false);

  useEffect(() => {
    (async () => {
      const [available, on] = await Promise.all([isBiometricAvailable(), getBiometricPreference()]);
      setBioAvailable(available);
      setBioOn(available && on);
    })();
  }, []);

  async function toggleBiometric(next: boolean) {
    if (next && !(await promptBiometric("Confirm to turn on the biometric lock"))) {
      Alert.alert("Not turned on", "Couldn't confirm your fingerprint or face.");
      return;
    }
    await setBiometricPreference(next);
    setBioOn(next);
  }

  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerClassName="p-4 gap-4">
      <Card>
        <View className="items-center mb-3">
          <Avatar photoKey={user?.profile} name={name} size={96} />
        </View>
        <Text className="text-2xl font-bold text-gray-900">{name || user?.email}</Text>
        <Text className="text-base text-gray-600 mb-2">{user?.email}</Text>
        <Row label="Role" value={user?.role?.name ?? user?.position} />
        <Row label="Branch" value={user?.designatedBranch} />
        <Row label="Collection" value={user?.transactionType} />
        {user?.role?.rep === 4 && <Row label="LO No." value={user?.loNo} />}
      </Card>
      <Card>
        <Pressable
          onPress={() => router.push("/(app)/change-password" as Href)}
          accessibilityRole="button"
          className="flex-row justify-between items-center min-h-[48px]"
        >
          <Text className="text-gray-900 text-lg font-semibold">Change password</Text>
          <Text className="text-brand-600 text-base font-semibold">Open →</Text>
        </Pressable>
      </Card>
      <PasskeyCard />
      <Card>
        <Text className="text-gray-900 text-lg font-bold mb-3">Text size</Text>
        <View className="flex-row gap-2">
          {SIZES.map((sz) => (
            <Pressable
              key={sz.value}
              onPress={() => setTextSize(sz.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: textSize === sz.value }}
              className={`flex-1 min-h-[48px] rounded-xl items-center justify-center border-2 ${
                textSize === sz.value ? "border-brand-500 bg-brand-50" : "border-gray-200"
              }`}
            >
              <Text className={`text-base font-semibold ${textSize === sz.value ? "text-brand-700" : "text-gray-700"}`}>{sz.label}</Text>
            </Pressable>
          ))}
        </View>
        {bioAvailable ? (
          <View className="flex-row items-center justify-between mt-5 min-h-[48px]">
            <View className="flex-1 pr-3">
              <Text className="text-gray-900 text-lg font-semibold">Biometric lock</Text>
              <Text className="text-gray-600 text-base">Face ID or fingerprint when reopening the app</Text>
            </View>
            <Switch value={bioOn} onValueChange={(v) => void toggleBiometric(v)} accessibilityLabel="Biometric lock" />
          </View>
        ) : null}
        <SettingRow icon="help-circle-outline" label="Help" hint="Common questions" onPress={() => router.push("/(app)/help" as Href)} />
      </Card>
      <BigButton label="Sign out" icon="log-out-outline" variant="danger" onPress={signOut} />
    </ScrollView>
  );
}
