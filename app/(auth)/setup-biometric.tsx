import { Text } from "@/components/AppText";
import { BigButton } from "@/components/ui";
import { setBiometricPreference } from "@/services/auth-storage";
import { isBiometricAvailable, promptBiometric } from "@/services/biometric-service";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

// Asked once after the first sign-in on a phone (from the passbook app).
export default function SetupBiometricScreen() {
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!(await isBiometricAvailable())) {
        router.replace("/(app)/(tabs)");
        return;
      }
      setChecking(false);
    })();
  }, []);

  async function enable() {
    setError(null);
    setSaving(true);
    try {
      // Asking now also triggers the phone's own permission prompt (Face ID on iOS).
      if (!(await promptBiometric("Confirm to turn on the biometric lock"))) {
        setError("Couldn't confirm your fingerprint or face. Try again, or turn it on later in Profile.");
        return;
      }
      await setBiometricPreference(true);
      router.replace("/(app)/(tabs)");
    } finally {
      setSaving(false);
    }
  }

  async function skip() {
    await setBiometricPreference(false);
    router.replace("/(app)/(tabs)");
  }

  if (checking) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator color="#0f6fde" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-white justify-center px-6">
      <View className="items-center mb-8">
        <View className="w-16 h-16 rounded-full bg-brand-50 items-center justify-center mb-4">
          <Ionicons name="finger-print-outline" size={30} color="#0f6fde" />
        </View>
        <Text className="text-2xl font-bold text-gray-900 mb-2 text-center">Turn on the biometric lock?</Text>
        <Text className="text-gray-600 text-base text-center">
          Ask for Face ID or your fingerprint whenever you reopen the app. This only affects this phone, not your
          biometric login on the LMS website.
        </Text>
      </View>
      {error ? (
        <View className="mb-4 p-4 rounded-xl bg-amber-50 border border-warning">
          <Text className="text-warning text-base">{error}</Text>
        </View>
      ) : null}
      <View className="gap-3">
        <BigButton label="Turn on" icon="finger-print" loading={saving} onPress={() => void enable()} />
        <BigButton label="Maybe later" variant="secondary" disabled={saving} onPress={() => void skip()} />
      </View>
    </View>
  );
}
