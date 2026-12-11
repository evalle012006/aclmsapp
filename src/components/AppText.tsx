import React from "react";
import { Text as RNText, type TextProps } from "react-native";
import { usePrefs } from "@/context/PreferencesContext";

// Drop-in replacement for react-native's Text (from the passbook app). With a larger text
// size, NativeWind `text-*` size classes go up one or two steps.
const STEPS = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl"];

function bump(className: string | undefined, by: number): string | undefined {
  if (!className || by === 0) return className;
  return className.replace(/(^|\s)text-(xs|sm|base|lg|xl|2xl|3xl|4xl|5xl)(?=\s|$)/g, (_m, pre: string, size: string) => {
    const i = STEPS.indexOf(size);
    return `${pre}text-${STEPS[Math.min(i + by, STEPS.length - 1)]}`;
  });
}

export function Text(props: TextProps & { className?: string }) {
  const { textSize } = usePrefs();
  const by = textSize === "large" ? 1 : textSize === "xlarge" ? 2 : 0;
  return <RNText {...props} className={bump(props.className, by)} />;
}
