const mockPost = jest.fn();
const mockEnd = jest.fn();
jest.mock("@/services/api", () => ({
  api: { post: (...a: any[]) => mockPost(...a) },
  endSessionForReauth: (...a: any[]) => mockEnd(...a),
}));

import { changePassword, validateNewPassword } from "@/services/password";

const ok = { currentPassword: "OldPass!9", newPassword: "N3w-Secret", confirmPassword: "N3w-Secret", email: "juan.cruz@ac.ph" };

beforeEach(() => { mockPost.mockReset(); mockEnd.mockReset(); });

describe("validateNewPassword", () => {
  it("accepts a good password", () => expect(validateNewPassword(ok)).toBeNull());
  it.each([
    ["no current password", { currentPassword: " " }, "Enter your current password."],
    ["too short", { newPassword: "a1b2c3", confirmPassword: "a1b2c3" }, "at least 8"],
    ["over 72 bytes", { newPassword: "é".repeat(37), confirmPassword: "é".repeat(37) }, "too long"],
    ["leading space", { newPassword: " N3w-Secret", confirmPassword: " N3w-Secret" }, "start or end"],
    ["one character repeated", { newPassword: "aaaaaaaa", confirmPassword: "aaaaaaaa" }, "same character"],
    ["common", { newPassword: "Password123", confirmPassword: "Password123" }, "too easy"],
    ["contains email name", { newPassword: "juan.cruz2026", confirmPassword: "juan.cruz2026" }, "email"],
    ["same as current", { newPassword: "OldPass!9", confirmPassword: "OldPass!9" }, "different"],
    ["confirm differs", { confirmPassword: "N3w-Secreu" }, "don't match"],
  ])("NEGATIVE: %s", (_n, patch, msg) => {
    expect(validateNewPassword({ ...ok, ...(patch as any) })).toContain(msg);
  });
});

describe("changePassword", () => {
  it("posts to lms and then ends the session so the user signs in again", async () => {
    mockPost.mockResolvedValue({ data: { success: true, user: {} } });
    expect(await changePassword("OldPass!9", "N3w-Secret")).toEqual({ success: true });
    expect(mockPost).toHaveBeenCalledWith("/v2/users/change-password", { currentPassword: "OldPass!9", newPassword: "N3w-Secret" });
    expect(mockEnd).toHaveBeenCalledWith("password_changed");
  });
  it("NEGATIVE: wrong current password: lms's message, still signed in", async () => {
    mockPost.mockResolvedValue({ data: { error: true, message: "Current password is incorrect." } });
    expect(await changePassword("bad", "N3w-Secret")).toEqual({ success: false, message: "Current password is incorrect." });
    expect(mockEnd).not.toHaveBeenCalled();
  });
  it("NEGATIVE: refusal without a message gets a default", async () => {
    mockPost.mockResolvedValue({ data: {} });
    expect(await changePassword("a", "b")).toEqual({ success: false, message: "Failed to update password." });
    expect(mockEnd).not.toHaveBeenCalled();
  });
  it("NEGATIVE: network failure throws and does not sign out", async () => {
    mockPost.mockRejectedValue(Object.assign(new Error("Network Error"), { isAxiosError: true }));
    await expect(changePassword("a", "b")).rejects.toThrow("Network Error");
    expect(mockEnd).not.toHaveBeenCalled();
  });
});
