import { Text } from "@/components/AppText";
import { useAuth } from "@/context/AuthContext";
import { getErrorMessage } from "@/services/api";
import { loginStaff } from "@/services/auth-service";
import { getBiometricPreference, getLastIdentifier } from "@/services/auth-storage";
import { isBiometricAvailable, promptBiometric } from "@/services/biometric-service";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, AppStateStatus, Image, Pressable, TextInput, View, Alert } from "react-native";

const MAX_BIOMETRIC_ATTEMPTS_BEFORE_PASSWORD_OPTION = 3;

// From the passbook app: asks for Face ID / fingerprint when the app is reopened with a
// session (cold start or back from the background), except right after signing in.
// A failed check never signs out; after a few tries it offers the LMS password instead.
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { isSignedIn, justSignedIn, consumeJustSignedIn, signOut, signIn } = useAuth();

  const [isLocked, setIsLocked] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [showPasswordFallback, setShowPasswordFallback] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fallbackError, setFallbackError] = useState<string | null>(null);

  const appState = useRef(AppState.currentState);
  // Showing the biometric sheet itself fires inactive -> active; without this a successful
  // unlock would lock again straight away.
  const suppressNextForegroundCheck = useRef(false);
  const attempts = useRef(0);

  const checkAvailability = useCallback(async () => {
    const [available, preferenceOn] = await Promise.all([isBiometricAvailable(), getBiometricPreference()]);
    return available && preferenceOn;
  }, []);

  const lockScreen = useCallback(async () => {
    setShowPasswordFallback(false);
    setFallbackError(null);
    attempts.current = 0;
    setEmail((await getLastIdentifier()) ?? "");
    setIsLocked(true);
  }, []);

  const attemptUnlock = useCallback(async () => {
    setIsAuthenticating(true);
    suppressNextForegroundCheck.current = true;
    const timeoutId = setTimeout(() => {
      suppressNextForegroundCheck.current = false;
    }, 3000);
    let failed = false;
    try {
      if (await promptBiometric("Unlock AC LMS")) {
        setIsLocked(false);
        return;
      }
      failed = true;
    } finally {
      setIsAuthenticating(false);
      clearTimeout(timeoutId);
    }
    if (failed) {
      attempts.current += 1;
      if (attempts.current >= MAX_BIOMETRIC_ATTEMPTS_BEFORE_PASSWORD_OPTION) setShowPasswordFallback(true);
    }
  }, []);

  async function handlePasswordFallback() {
    setFallbackError(null);
    if (!email.trim() || !password) {
      setFallbackError("Enter your email and password.");
      return;
    }
    setIsAuthenticating(true);
    try {
      const res = await loginStaff({ email, password });
      if (res.success && res.user) {
        const { token, refreshToken, ...user } = res.user;
        if (![3, 4].includes(user.role?.rep)) {
          setFallbackError("This app is for Loan Officers and Branch Managers.");
          return;
        }
        await signIn(token, refreshToken ?? null, user);
        consumeJustSignedIn();
        setIsLocked(false);
        setPassword("");
        return;
      }
      setFallbackError(res.message ?? "Email or password is incorrect.");
    } catch (err) {
      setFallbackError(getErrorMessage(err));
    } finally {
      setIsAuthenticating(false);
    }
  }

  // Cold start with a saved session.
  useEffect(() => {
    if (!isSignedIn) return;
    (async () => {
      if (justSignedIn) {
        consumeJustSignedIn();
        return;
      }
      if (await checkAvailability()) await lockScreen();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  // Back from the background.
  useEffect(() => {
    if (!isSignedIn) return;
    const sub = AppState.addEventListener("change", async (next: AppStateStatus) => {
      const cameToForeground = (appState.current ?? "active").match(/inactive|background/) && next === "active";
      appState.current = next;
      if (!cameToForeground) return;
      if (suppressNextForegroundCheck.current) {
        suppressNextForegroundCheck.current = false;
        return;
      }
      if (await checkAvailability()) await lockScreen();
    });
    return () => sub.remove();
  }, [isSignedIn, checkAvailability, lockScreen]);

  if (!isSignedIn || !isLocked) return <>{children}</>;

  return (
    <View className="flex-1 bg-white items-center justify-center px-6">
      <Image source={require("../../assets/images/logo.png")} style={{ width: 96, height: 96 }} resizeMode="contain" accessibilityLabel="AmberCash" />
      <Text className="text-gray-900 font-bold text-xl mt-4 mb-1">AC LMS is locked</Text>
      <Text className="text-gray-600 text-base mb-8 text-center">Unlock with Face ID or your fingerprint to continue.</Text>

      {!showPasswordFallback ? (
        <>
          <Pressable
            onPress={attemptUnlock}
            disabled={isAuthenticating}
            accessibilityRole="button"
            className="bg-brand-500 rounded-2xl min-h-[56px] px-6 mb-4 w-full items-center justify-center flex-row gap-2"
          >
            {isAuthenticating ? (
              <ActivityIndicator color="white" />
            ) : (
              <>
                <Ionicons name="finger-print" size={24} color="#ffffff" />
                <Text className="text-white font-semibold text-lg">Unlock</Text>
              </>
            )}
          </Pressable>
          <Pressable onPress={() => setShowPasswordFallback(true)} accessibilityRole="button" className="min-h-[48px] justify-center mb-2">
            <Text className="text-brand-600 text-base font-medium">Use password instead</Text>
          </Pressable>
        </>
      ) : (
        <View className="w-full">
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            className="border border-gray-300 rounded-xl px-4 min-h-[52px] text-base text-gray-900 mb-3"
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            secureTextEntry
            className="border border-gray-300 rounded-xl px-4 min-h-[52px] text-base text-gray-900 mb-2"
          />
          {fallbackError ? <Text className="text-danger text-base mb-2">{fallbackError}</Text> : null}
          <Pressable
            onPress={handlePasswordFallback}
            disabled={isAuthenticating}
            accessibilityRole="button"
            className="bg-brand-500 rounded-2xl min-h-[56px] items-center justify-center mb-3"
          >
            {isAuthenticating ? <ActivityIndicator color="white" /> : <Text className="text-white font-semibold text-lg">Sign in</Text>}
          </Pressable>
          <Pressable onPress={() => setShowPasswordFallback(false)} accessibilityRole="button" className="items-center min-h-[48px] justify-center mb-2">
            <Text className="text-gray-600 text-base">Try Face ID / fingerprint again</Text>
          </Pressable>
        </View>
      )}

      <Pressable onPress={() => signOut().catch((e) => Alert.alert("Cannot sign out", e?.message ?? String(e)))} accessibilityRole="button" className="min-h-[48px] justify-center">
        <Text className="text-gray-600 text-base">Not you? Sign out</Text>
      </Pressable>
    </View>
  );
}
