import { LmsWebView } from "@/components/LmsWebView";
import { Stack } from "expo-router";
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
    </View>
  );
}
