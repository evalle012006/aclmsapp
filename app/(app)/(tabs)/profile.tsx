import { Text } from "@/components/AppText";
import { BigButton, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/Avatar";
import { ScrollView, View } from "react-native";

function Row({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <View className="flex-row justify-between py-3 border-b border-gray-100">
      <Text className="text-base text-gray-600">{label}</Text>
      <Text className="text-base font-semibold text-gray-900">{value ?? "—"}</Text>
    </View>
  );
}

export default function ProfileScreen() {
  const { user, signOut } = useAuth();
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ");
  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerClassName="p-4 gap-4">
      <Card>
        <View className="items-center mb-3">
          <Avatar photoKey={user?.profile} name={name} size={96} />
        </View>
        <Text className="text-2xl font-bold text-gray-900">{name || user?.email}</Text>
        <Text className="text-base text-gray-600 mb-2">{user?.email}</Text>
        <Row label="Role" value={user?.role?.name ?? user?.position} />
        <Row label="Branch" value={user?.designatedBranch} />
        <Row label="Collection" value={user?.transactionType} />
        {user?.role?.rep === 4 && <Row label="LO No." value={user?.loNo} />}
      </Card>
      <BigButton label="Sign out" icon="log-out-outline" variant="danger" onPress={signOut} />
    </ScrollView>
  );
}
