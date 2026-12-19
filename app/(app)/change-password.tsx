import { Text } from "@/components/AppText";
import { ErrorBanner } from "@/components/StatusViews";
import { BigButton } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { getErrorMessage } from "@/services/api";
import { changePassword, validateNewPassword } from "@/services/password";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, TextInput } from "react-native";

// Same layout as the client app's change-password screen. After a change lms ends every staff
// session, so the app goes to sign-in (the root layout redirects once the user is cleared).
export default function ChangePasswordScreen() {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    setError(null);
    const problem = validateNewPassword({ currentPassword, newPassword, confirmPassword, email: user?.email });
    if (problem) {
      setError(problem);
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await changePassword(currentPassword, newPassword);
      if (!result.success) {
        setError(result.message);
        setCurrentPassword("");
      }
      // Success: signed out; the sign-in screen says why.
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  const input = "border border-gray-300 rounded-2xl px-4 py-4 text-lg text-gray-900 mb-4";
  return (
    <KeyboardAvoidingView className="flex-1 bg-white" behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerClassName="px-6 pt-6 pb-10" keyboardShouldPersistTaps="handled">
        <Text className="text-gray-500 mb-6">After you save, you will sign in again with the new password on this phone.</Text>

        <Text className="text-base font-semibold text-gray-800 mb-2">Current password</Text>
        <TextInput value={currentPassword} onChangeText={setCurrentPassword} placeholder="Current password"
          secureTextEntry autoCapitalize="none" autoComplete="password" textContentType="password" className={input} />

        <Text className="text-base font-semibold text-gray-800 mb-2">New password</Text>
        <TextInput value={newPassword} onChangeText={setNewPassword} placeholder="At least 8 characters"
          secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" className={input} />

        <Text className="text-base font-semibold text-gray-800 mb-2">Confirm new password</Text>
        <TextInput value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Re-enter new password"
          secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" className={`${input} mb-2`} />

        {error && <ErrorBanner message={error} />}

        <BigButton label="Save Password" loading={isSubmitting} onPress={() => void handleSubmit()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
