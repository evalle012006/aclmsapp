import { HeaderLogoutButton } from "@/components/HeaderLogoutButton";
import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";

type IconName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IconName, inactive: IconName) {
  // eslint-disable-next-line react/display-name
  return ({ color, focused }: { color: import("react-native").ColorValue; focused: boolean }) => (
    <Ionicons name={focused ? active : inactive} size={28} color={color as string} />
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerTitleStyle: { fontSize: 20, fontWeight: "700" },
        headerRight: () => <HeaderLogoutButton />,
        tabBarActiveTintColor: "#0c5bb8",
        tabBarInactiveTintColor: "#4b5563",
        tabBarLabelStyle: { fontSize: 14, fontWeight: "600" },
        tabBarStyle: { paddingTop: 6 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: tabIcon("home", "home-outline") }} />
      <Tabs.Screen name="collection" options={{ title: "Collection", tabBarIcon: tabIcon("cash", "cash-outline") }} />
      <Tabs.Screen name="loans" options={{ title: "Loans", tabBarIcon: tabIcon("document-text", "document-text-outline") }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: tabIcon("person-circle", "person-circle-outline") }} />
    </Tabs>
  );
}
