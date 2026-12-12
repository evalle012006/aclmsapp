import { AppLockGate } from "@/components/AppLockGate";
import { useAuth } from "@/context/AuthContext";
import { Redirect, Stack } from "expo-router";

export default function AppLayout() {
  const { isSignedIn, isLoading } = useAuth();
  // Guards deep links into (app)/* when signed out.
  if (!isLoading && !isSignedIn) return <Redirect href="/(auth)/login" />;

  return (
    <AppLockGate>
    <Stack
      screenOptions={{
        headerTitleStyle: { fontSize: 20, fontWeight: "700" },
        headerTintColor: "#0c5bb8",
        headerStyle: { backgroundColor: "#ffffff" },
        headerBackTitle: "Back",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="group/[groupId]" options={{ title: "Group" }} />
      <Stack.Screen name="help" options={{ title: "Help" }} />
      <Stack.Screen name="loan/new" options={{ title: "New loan application" }} />
      <Stack.Screen name="laf" options={{ title: "Client application" }} />
      <Stack.Screen name="ci" options={{ title: "CI investigation" }} />
      <Stack.Screen name="outbox" options={{ title: "Unsent entries" }} />
    </Stack>
    </AppLockGate>
  );
}
