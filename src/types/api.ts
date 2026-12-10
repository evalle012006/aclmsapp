// Shapes returned by the lms API that the app reads.

export interface StaffRole {
  rep: number; // 1 root, 2 area/regional, 3 branch manager, 4 loan officer (lms convention)
  name?: string;
  shortCode?: string;
}

export interface StaffUser {
  _id: string;
  firstName?: string;
  lastName?: string;
  email: string;
  position?: string;
  role: StaffRole;
  designatedBranch?: string;
  designatedBranchId?: string;
  transactionType?: "daily" | "weekly";
  loNo?: number;
  mustChangePassword?: boolean;
  profile?: string | null; // storage key of the photo; shown via /signed-url
}

export interface StaffLoginResponse {
  success?: boolean;
  error?: boolean;
  locked?: boolean;
  onLeave?: boolean;
  message?: string;
  user?: StaffUser & { token: string; refreshToken?: string };
}
