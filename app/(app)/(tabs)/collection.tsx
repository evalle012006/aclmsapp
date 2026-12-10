import { EmptyState } from "@/components/StatusViews";
import { View } from "react-native";

// Placeholder: the group summary (doc "Loan Officer View per group") and the
// group collection sheet are built once the phase 1 questions are answered.
export default function CollectionScreen() {
  return (
    <View className="flex-1 bg-gray-50">
      <EmptyState message="Your groups and today's collection will show here." />
    </View>
  );
}
