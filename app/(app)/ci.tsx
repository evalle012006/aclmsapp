import { LmsWebView } from "@/components/LmsWebView";
import { BigButton } from "@/components/ui";
import { router, Stack, type Href } from "expo-router";
import { Alert, View } from "react-native";

// CI Investigation: the web page itself (lms /mobile/ci-investigation), with its search,
// review and approve/decline, face enrollment, offline field work and promote-to-loan.
// Promote-to-loan continues on the web's Add Loan form (lms /mobile/loan-add) with the CI
// details filled in, then comes back here.
export default function CiScreen() {
  return (
    <View className="flex-1 bg-white">
      <Stack.Screen options={{ title: "CI investigation" }} />
      <LmsWebView
        path="/mobile/ci-investigation"
        onMessage={(msg) => {
          if (msg?.type === "loanSaved") Alert.alert("Loan application saved", "It is now in the pending list on the Loans tab.");
        }}
      />
      <View className="p-3 border-t border-gray-200">
        <BigButton label="CI without signal (offline)" icon="cloud-offline-outline" variant="secondary" onPress={() => router.push("/(app)/ci-offline" as Href)} />
      </View>
    </View>
  );
}
