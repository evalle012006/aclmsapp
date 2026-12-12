import { LmsWebView } from "@/components/LmsWebView";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Alert, View } from "react-native";

// Final approval on v2 client-flow branches: the web's own DisbursementPhotoModal (disbursement
// photo, client face check or saved photo, approver check) in lms /mobile/loan-final-approve.
// The loans were already re-checked fresh on the Loan approval screen; the page reads them
// again and posts approve-by-batch with one request id (no double approval on a resend).
export default function FinalApproveScreen() {
  const { ids } = useLocalSearchParams<{ ids: string }>();
  return (
    <View className="flex-1 bg-white">
      <Stack.Screen options={{ title: "Final approval" }} />
      <LmsWebView
        path={`/mobile/loan-final-approve?ids=${encodeURIComponent(ids ?? "")}`}
        onMessage={(msg) => {
          if (msg?.type === "approved") {
            Alert.alert("Approved", `${msg.count ?? ""} loan(s) approved.`.trim());
            router.back();
          } else if (msg?.type === "close") router.back();
        }}
      />
    </View>
  );
}
