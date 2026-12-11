import { LmsWebView } from "@/components/LmsWebView";
import { Stack } from "expo-router";
import { View } from "react-native";

// CI Investigation: the web page itself (lms /mobile/ci-investigation), with its search,
// review, face enrollment, offline field work and promote-to-loan, inside the app.
export default function CiScreen() {
  return (
    <View className="flex-1 bg-white">
      <Stack.Screen options={{ title: "CI investigation" }} />
      <LmsWebView path="/mobile/ci-investigation" />
    </View>
  );
}
