import { api, endSessionForReauth } from "./api";

// Staff change password: lms /v2/users/change-password (the account is always the signed-in
// staff). On success lms revokes every staff refresh token, so the app signs out and the
// staff signs in again with the new password.

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything past 72 bytes

const COMMON_PASSWORDS = new Set([
  "password", "password1", "12345678", "123456789", "1234567890", "qwertyui",
  "qwerty123", "11111111", "00000000", "abcd1234", "iloveyou", "ambercash",
  "password123", "87654321", "abcdefgh",
]);

const utf8Length = (s: string) => new TextEncoder().encode(s).length;

/** Same rules as the client app, with the staff email (and its name part) as the identifier. */
export function validateNewPassword(params: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  email?: string | null;
}): string | null {
  const { currentPassword, newPassword, confirmPassword, email } = params;
  if (!currentPassword.trim()) return "Enter your current password.";
  if (typeof newPassword !== "string" || newPassword.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (utf8Length(newPassword) > MAX_PASSWORD_BYTES) return "Password is too long.";
  if (newPassword.trim() !== newPassword) return "Password can't start or end with a space.";
  if (/^(.)\1+$/.test(newPassword)) return "Password can't be the same character repeated.";
  if (COMMON_PASSWORDS.has(newPassword.toLowerCase())) return "That password is too easy to guess. Choose another.";
  const lower = newPassword.toLowerCase();
  const id = email?.trim().toLowerCase();
  const local = id?.split("@")[0];
  if ((id && lower.includes(id)) || (local && local.length >= 3 && lower.includes(local))) {
    return "Password can't contain your email.";
  }
  if (newPassword === currentPassword.trim()) return "Choose a different password than your current one.";
  if (newPassword !== confirmPassword) return "Passwords don't match.";
  return null;
}

export type ChangePasswordResult = { success: true } | { success: false; message: string };

/** lms answers refusals with 200 + error:true. On success the session ends (see endSessionForReauth). */
export async function changePassword(currentPassword: string, newPassword: string): Promise<ChangePasswordResult> {
  const { data } = await api.post("/v2/users/change-password", { currentPassword, newPassword });
  if (!data?.success) return { success: false, message: data?.message ?? "Failed to update password." };
  await endSessionForReauth("password_changed");
  return { success: true };
}
