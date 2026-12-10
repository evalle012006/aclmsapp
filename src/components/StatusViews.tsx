import React from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/AppText";

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View className="mx-4 mt-4 p-5 rounded-2xl bg-red-50 border border-red-200" accessibilityRole="alert">
      <Text className="text-red-700 text-base font-medium leading-6">{message}</Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          className="mt-3 self-start min-h-[48px] justify-center px-5 rounded-xl bg-brand-500"
        >
          <Text className="text-white text-base font-semibold">Try again</Text>
        </Pressable>
      )}
    </View>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <View className="items-center justify-center py-16 px-6">
      <Text className="text-gray-600 text-lg text-center leading-7">{message}</Text>
    </View>
  );
}
