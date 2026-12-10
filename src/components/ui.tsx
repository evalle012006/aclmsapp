import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import React from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "@/components/AppText";

// Shared building blocks (from the passbook app): body text 16+, touch targets 48+.

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <View className={`bg-white rounded-3xl p-5 shadow-sm ${className}`}>{children}</View>;
}

export function BigButton({
  label,
  icon,
  onPress,
  variant = "primary",
  loading,
  disabled,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
  disabled?: boolean;
}) {
  const styles =
    variant === "primary"
      ? "bg-brand-500"
      : variant === "danger"
      ? "bg-white border-2 border-danger"
      : "bg-white border-2 border-brand-500";
  const textColor = variant === "primary" ? "text-white" : variant === "danger" ? "text-danger" : "text-brand-600";
  const iconColor = variant === "primary" ? "#ffffff" : variant === "danger" ? "#dc2626" : "#0c5bb8";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`min-h-[56px] rounded-2xl px-5 py-3 flex-row items-center justify-center gap-2 ${styles} ${disabled || loading ? "opacity-60" : ""}`}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? "white" : "#0f6fde"} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={24} color={iconColor} />}
          <Text className={`text-lg font-semibold ${textColor}`}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function ProgressBar({ value, color = "#0f6fde" }: { value: number; color?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View
      className="h-4 rounded-full bg-gray-200 overflow-hidden"
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
    >
      <View style={{ width: `${pct}%`, backgroundColor: color }} className="h-4 rounded-full" />
    </View>
  );
}

export function Pill({ label, tone }: { label: string; tone: "good" | "warn" | "bad" | "neutral" }) {
  const map = {
    good: ["bg-green-100", "text-green-800"],
    warn: ["bg-amber-100", "text-amber-800"],
    bad: ["bg-red-100", "text-red-800"],
    neutral: ["bg-gray-100", "text-gray-700"],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View className={`px-3 py-1 rounded-full self-start ${bg}`}>
      <Text className={`text-sm font-semibold ${fg}`}>{label}</Text>
    </View>
  );
}

// Tabs screens hidden from the tab bar have no back arrow by default.
export function BackButton({ fallback = "/(app)/(tabs)/collection" as Href }: { fallback?: Href }) {
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      hitSlop={8}
      className="flex-row items-center min-h-[48px] pl-2 pr-4"
    >
      <Ionicons name="chevron-back" size={28} color="#0f6fde" />
      <Text className="text-brand-600 text-lg font-medium">Back</Text>
    </Pressable>
  );
}

export function SettingRow({
  icon,
  label,
  hint,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="flex-row items-center gap-4 min-h-[64px] py-3"
    >
      <View className="w-12 h-12 rounded-full bg-brand-50 items-center justify-center">
        <Ionicons name={icon} size={26} color="#0f6fde" />
      </View>
      <View className="flex-1">
        <Text className="text-gray-900 text-lg font-semibold">{label}</Text>
        {!!hint && <Text className="text-gray-600 text-base">{hint}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={24} color="#6b7280" />
    </Pressable>
  );
}
