import * as LocalAuthentication from "expo-local-authentication";

// Same as the passbook app: a phone-level unlock for a session that is already signed in.
// It never talks to lms and is not the web's biometric passkey (users.biometricCredentialId),
// so turning it on or off here changes nothing on the web.

export async function isBiometricAvailable(): Promise<boolean> {
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  if (!hasHardware) return false;
  return LocalAuthentication.isEnrolledAsync();
}

export async function promptBiometric(reason = "Unlock AC LMS"): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: reason,
    cancelLabel: "Cancel",
    // The phone's own passcode is still something only its owner knows.
    disableDeviceFallback: false,
  });
  return result.success;
}
