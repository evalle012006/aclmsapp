import { Text } from "@/components/AppText";
import { BigButton } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { consumeSignOutReason, getErrorMessage } from "@/services/api";
import { loginStaff } from "@/services/auth-service";
import { loginWithPasskey, PasskeyCancelled, passkeysSupported } from "@/services/passkey";
import type { StaffLoginResponse } from "@/types/api";
import { getLastIdentifier, hasBiometricPreference, setLastIdentifier } from "@/services/auth-storage";
import { router, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Loan Officers and Branch Managers are the phase 1 audience (lms role.rep 4 and 3).
const ALLOWED_REPS = [3, 4];

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);

  useEffect(() => {
    getLastIdentifier().then((v) => v && setEmail(v));
    // lms ended the session because the password was changed or must be changed.
    const reason = consumeSignOutReason();
    if (reason === "password_changed") setError("Password changed. Sign in again with your new password.");
    else if (reason === "password_change_required") {
      setError("Your password was changed or must be changed. Change it on the LMS website if asked, then sign in again.");
    }
  }, []);

  // Shared by the password and passkey sign-in: same role and password-change rules.
  async function finish(res: StaffLoginResponse, identifier: string | null) {
    if (!res.success || !res.user) {
      setError(res.message ?? "Email or password is incorrect.");
      return;
    }
    const { token, refreshToken, ...user } = res.user;
    if (!ALLOWED_REPS.includes(user.role?.rep)) {
      setError("This app is for Loan Officers and Branch Managers.");
      return;
    }
    if (user.mustChangePassword) {
      // ASSUMPTION: password change stays on the web app for now.
      setError("Please change your password on the LMS website first, then sign in here.");
      return;
    }
    await setLastIdentifier(identifier ?? user.email ?? "");
    await signIn(token, refreshToken ?? null, user);
    // First sign-in on this phone: offer the biometric lock once.
    router.replace(((await hasBiometricPreference()) ? "/(app)/(tabs)" : "/(auth)/setup-biometric") as Href);
  }

  async function handlePasskey() {
    setError(null);
    setPasskeyLoading(true);
    try {
      await finish(await loginWithPasskey(), null);
    } catch (e) {
      if (e instanceof PasskeyCancelled) return;
      const m = getErrorMessage(e);
      setError(m === "Something went wrong. Please try again." && e instanceof Error ? e.message : m);
    } finally {
      setPasskeyLoading(false);
    }
  }

  async function handleLogin() {
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await finish(await loginStaff({ email, password }), email.trim());
    } catch (e) {
      const m = getErrorMessage(e);
      setError(m === "Something went wrong. Please try again." && e instanceof Error ? e.message : m);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-white">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerClassName="flex-grow justify-center px-6 py-10" keyboardShouldPersistTaps="handled">
          <View className="items-center mb-8">
            <Image source={require("../../assets/images/logo.png")} style={{ width: 112, height: 112 }} resizeMode="contain" accessibilityLabel="AmberCash" />
          </View>
          <Text className="text-3xl font-bold text-gray-900">AC LMS</Text>
          <Text className="text-lg text-gray-600 mt-1 mb-8">Sign in with your LMS account</Text>

          <Text className="text-base font-semibold text-gray-800 mb-2">Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            className="min-h-[56px] rounded-2xl border border-gray-300 px-4 text-lg text-gray-900 mb-5"
            placeholder="name@ambercashph.com"
            placeholderTextColor="#9ca3af"
          />

          <Text className="text-base font-semibold text-gray-800 mb-2">Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            onSubmitEditing={handleLogin}
            className="min-h-[56px] rounded-2xl border border-gray-300 px-4 text-lg text-gray-900 mb-5"
          />

          {!!error && (
            <View className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-5" accessibilityRole="alert">
              <Text className="text-red-700 text-base">{error}</Text>
            </View>
          )}

          <BigButton label="Sign in" onPress={handleLogin} loading={loading} />
          {passkeysSupported() ? (
            <View className="mt-3">
              <BigButton label="Sign in with passkey" variant="secondary" icon="finger-print-outline" onPress={handlePasskey} loading={passkeyLoading} />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
