import { LmsWebView } from "@/components/LmsWebView";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Alert, View } from "react-native";

// Approve loans with the web's own approval screen (lms /mobile/approve-loans): disbursement
// photo, approving officer, staff biometric and client face verification (face-api.js),
// with the same thresholds and logs as the website. Only loan ids go in the URL.
export default function ApproveLoansScreen() {
  const { ids } = useLocalSearchParams<{ ids: string }>();
  return (
    <View className="flex-1 bg-white">
      <Stack.Screen options={{ title: "Approve loans" }} />
      <LmsWebView
        path={`/mobile/approve-loans?ids=${encodeURIComponent(String(ids ?? ""))}`}
        onMessage={(msg) => {
          if (msg?.type === "done") {
            Alert.alert("Loans updated", "The approval was sent. Check the list for the result.", [{ text: "OK", onPress: () => router.back() }]);
          }
        }}
      />
    </View>
  );
}
