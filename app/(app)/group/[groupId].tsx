import { EmptyState } from "@/components/StatusViews";
import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

// Placeholder for the group collection sheet (doc: per-slot client rows).
// Its row rules live in the lms web page today; see the open question on
// moving them into an lms endpoint before building this screen.
export default function GroupSheetScreen() {
  const { name } = useLocalSearchParams<{ groupId: string; name?: string; date?: string }>();
  return (
    <View className="flex-1 bg-gray-50">
      <Stack.Screen options={{ title: name ?? "Group" }} />
      <EmptyState message="The group's collection sheet will show here." />
    </View>
  );
}
