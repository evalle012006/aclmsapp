import React from "react";
import { Text as RNText, type TextProps } from "react-native";

// Single place to add text-size preferences later (the passbook app bumps
// NativeWind text-* classes here).
export function Text(props: TextProps & { className?: string }) {
  return <RNText {...props} />;
}
