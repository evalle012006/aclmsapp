import { api } from "./api";

// Same calls as the web dashboard (lms src/components/dashboard/DashboardPage.js).
// lms scopes them by the signed-in user: a Loan Officer sees their own clients,
// a Branch Manager their branch.

export interface DashboardSummary {
  activeClients?: number;
  pendingClients?: number;
  mispaymentPerson?: number;
  pastDuePerson?: number;
  mcbu?: number;
  csf?: number;
  totalLoanRelease?: number;
  totalLoanBalance?: number;
  pastDueAmount?: number;
  excusedLoanBalance?: number;
  loanCollectionDaily?: number;
  currentReleasePerson_New?: number;
  currentReleasePerson_Rel?: number;
  currentReleaseAmount?: number;
}

export interface DashboardStatus {
  totalProspectClients?: number;
  cashOnHand?: number | null;
  bankBalance?: number | null;
}

export async function getDashboardSummary(date: string): Promise<DashboardSummary> {
  const { data } = await api.get("/v2/dashboard", {
    params: { date_added: date, currentDate: date, filter: "daily", type: "summary" },
    timeout: 30000,
  });
  if (data?.success === false) throw new Error(data.message ?? "Could not load the dashboard.");
  return (data?.data?.[0] ?? {}) as DashboardSummary;
}

export async function getDashboardStatus(date: string): Promise<DashboardStatus> {
  const { data } = await api.get("/v2/dashboard/status", { params: { date } });
  if (data?.success === false || !data?.data) throw new Error(data?.message ?? "Could not load the dashboard status.");
  return data.data as DashboardStatus;
}

// Stored files (profile photos) are private; lms hands out a 1-hour signed URL.
export async function getSignedUrl(key: string): Promise<string | null> {
  const { data } = await api.get("/signed-url", { params: { key } });
  return (data?.url as string) ?? null;
}
