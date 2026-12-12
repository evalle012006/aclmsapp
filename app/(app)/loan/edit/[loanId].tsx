import { LmsWebView } from "@/components/LmsWebView";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Alert, View } from "react-native";

// Edit a pending loan application: the web's own edit form (lms /mobile/loan-edit/[uuid],
// AddLoanPage mode="edit"), so every rule and the save are exactly the web's.
export default function EditLoanScreen() {
  const { loanId } = useLocalSearchParams<{ loanId: string }>();
  return (
    <View className="flex-1 bg-white">
      <Stack.Screen options={{ title: "Edit loan application" }} />
      <LmsWebView
        path={`/mobile/loan-edit/${encodeURIComponent(loanId)}`}
        onMessage={(msg) => {
          if (msg?.type === "loanSaved") {
            Alert.alert("Saved", "The loan application was updated.");
            router.back();
          } else if (msg?.type === "close") router.back();
        }}
      />
    </View>
  );
}
