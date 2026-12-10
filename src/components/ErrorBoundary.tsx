import React from "react";
import { Pressable, Text, View } from "react-native";

type State = { failed: boolean };

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#ffffff" }}>
        <Text style={{ fontSize: 24, fontWeight: "700", color: "#111827", textAlign: "center" }}>
          Something went wrong
        </Text>
        <Text style={{ fontSize: 18, color: "#374151", textAlign: "center", marginTop: 12, lineHeight: 26 }}>
          Please try again. Nothing you entered was saved unless you saw a confirmation.
        </Text>
        <Pressable
          onPress={() => this.setState({ failed: false })}
          accessibilityRole="button"
          style={{ marginTop: 24, backgroundColor: "#0c5bb8", paddingVertical: 16, paddingHorizontal: 32, borderRadius: 14, minHeight: 56, justifyContent: "center" }}
        >
          <Text style={{ color: "#ffffff", fontSize: 18, fontWeight: "700" }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}
