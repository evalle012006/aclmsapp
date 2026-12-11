import { Text } from "@/components/AppText";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { FlatList, Modal, Pressable, TextInput, View, type TextInputProps } from "react-native";

// Form building blocks for the loan application (large text, 48pt+ targets).

export function Field({ label, error, ...input }: TextInputProps & { label: string; error?: string }) {
  return (
    <View className="mb-4">
      <Text className="text-gray-700 text-base font-semibold mb-1">{label}</Text>
      <TextInput
        {...input}
        placeholderTextColor="#9ca3af"
        className={`min-h-[52px] rounded-xl border bg-gray-50 px-4 text-lg text-gray-900 ${error ? "border-danger border-2" : "border-gray-300"} ${
          input.editable === false ? "opacity-60" : ""
        }`}
      />
      {error ? <Text className="text-danger text-base mt-1">{error}</Text> : null}
    </View>
  );
}

export type Option = { value: any; label: string; hint?: string };

// A field that opens a list to pick from.
export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = "Select",
  disabled,
  error,
}: {
  label: string;
  value: any;
  options: Option[];
  onChange: (value: any) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View className="mb-4">
      <Text className="text-gray-700 text-base font-semibold mb-1">{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        className={`min-h-[52px] rounded-xl border bg-gray-50 px-4 flex-row items-center justify-between ${
          error ? "border-danger border-2" : "border-gray-300"
        } ${disabled ? "opacity-60" : ""}`}
      >
        <Text className={`text-lg flex-1 ${current ? "text-gray-900" : "text-gray-400"}`} numberOfLines={1}>
          {current?.label ?? placeholder}
        </Text>
        <Ionicons name="chevron-down" size={22} color="#6b7280" />
      </Pressable>
      {error ? <Text className="text-danger text-base mt-1">{error}</Text> : null}
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <Pressable className="flex-1 bg-black/40" onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View className="bg-white rounded-t-3xl max-h-[75%] pb-8">
          <View className="flex-row justify-between items-center px-5 py-2 border-b border-gray-100">
            <Text className="text-gray-900 text-lg font-bold">{label}</Text>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close" className="min-h-[48px] min-w-[48px] items-center justify-center">
              <Ionicons name="close" size={26} color="#374151" />
            </Pressable>
          </View>
          <FlatList
            data={options}
            keyExtractor={(o) => String(o.value)}
            ListEmptyComponent={<Text className="text-gray-500 text-base p-5">Nothing to choose from.</Text>}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  setOpen(false);
                  onChange(item.value);
                }}
                accessibilityRole="button"
                className="min-h-[52px] px-5 py-2 flex-row items-center justify-between border-b border-gray-50"
              >
                <View className="flex-1">
                  <Text className="text-gray-900 text-base">{item.label}</Text>
                  {item.hint ? <Text className="text-gray-500 text-sm">{item.hint}</Text> : null}
                </View>
                {item.value === value ? <Ionicons name="checkmark" size={22} color="#0f6fde" /> : null}
              </Pressable>
            )}
          />
        </View>
      </Modal>
    </View>
  );
}

export function ReadOnly({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <View className="mb-3">
      <Text className="text-gray-500 text-sm font-semibold uppercase">{label}</Text>
      <Text className="text-gray-900 text-lg">{value || "—"}</Text>
    </View>
  );
}

export function Chips({ options, value, onChange }: { options: Option[]; value: any; onChange: (v: any) => void }) {
  return (
    <View className="flex-row flex-wrap gap-2 mb-4">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            className={`min-h-[48px] px-4 rounded-full items-center justify-center border-2 ${on ? "bg-brand-500 border-brand-500" : "bg-white border-gray-200"}`}
          >
            <Text className={`text-base font-semibold ${on ? "text-white" : "text-gray-700"}`}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Banner({ tone, title, text }: { tone: "checking" | "danger" | "warning" | "success" | "info"; title: string; text?: string }) {
  const cls = {
    checking: "bg-gray-50 border-gray-200",
    danger: "bg-red-50 border-danger",
    warning: "bg-amber-50 border-warning",
    success: "bg-green-50 border-green-500",
    info: "bg-brand-50 border-brand-500",
  }[tone];
  return (
    <View className={`rounded-2xl border p-4 mb-4 ${cls}`}>
      <Text className="text-gray-900 text-base font-bold">{title}</Text>
      {text ? <Text className="text-gray-700 text-base mt-1">{text}</Text> : null}
    </View>
  );
}
