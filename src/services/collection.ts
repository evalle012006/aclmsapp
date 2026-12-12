import { summarizeGroups, type GroupSummary, type RawGroupRow } from "@/utils/group-summary";
import { api } from "./api";

// Read-only calls to the existing lms web endpoints (/api/v2/*), which accept
// the staff Bearer token. Same parameters the web Collection pages send.

export interface LoOption {
  _id: string;
  firstName?: string;
  lastName?: string;
  loNo?: number;
}

export interface GroupInfo {
  _id: string;
  name: string;
  groupNo?: number;
  day?: string;
  time?: string;
  occurence?: "daily" | "weekly";
}

function unwrap<T>(data: any, key: string): T {
  if (!data?.success) throw new Error(data?.message ?? "Could not load data.");
  return data[key] as T;
}

// The LMS system date (Asia/Manila), which may differ from the phone's date.
export async function getSystemDate(): Promise<string> {
  const { data } = await api.get("/v2/settings/current-date");
  return data.currentDate as string;
}

export async function getBranchLos(branchCode: string): Promise<LoOption[]> {
  const { data } = await api.get("/v2/users/list", { params: { loOnly: true, branchCode, size: 100 } });
  const users = unwrap<LoOption[]>(data, "users") ?? [];
  return [...users].sort((a, b) => (a.loNo ?? 0) - (b.loNo ?? 0));
}

export async function getLoGroups(loId: string, occurence: string): Promise<GroupInfo[]> {
  const { data } = await api.get("/v2/groups/list-by-group-occurence", { params: { mode: "filter", occurence, loId } });
  return unwrap<GroupInfo[]>(data, "groups") ?? [];
}

export async function getGroupSummaries(params: {
  groupIds: string[];
  date: string;
  systemDate: string;
  mode: string;
}): Promise<GroupSummary[]> {
  const dayName = new Date(`${params.date}T00:00:00`).toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
  const { data } = await api.get("/v2/transactions/cash-collections/get-all-loans-per-group-v2", {
    params: {
      date: params.date,
      mode: params.mode,
      groupIds: JSON.stringify(params.groupIds),
      dayName,
      currentDate: params.systemDate,
    },
    timeout: 30000,
  });
  const rows = unwrap<RawGroupRow[]>(data, "data") ?? [];
  return summarizeGroups(rows, params.date !== params.systemDate);
}

// Offline LAF for existing members: the same cache the web's "Prepare for Field" loads
// (lms public/laf/lookup-client mode=all; needs the group's valid QR token).
export async function getLafMembers(groupId: string, qrToken: string) {
  const { data } = await api.get("/public/laf/lookup-client", { params: { groupId, mode: "all", qrToken }, timeout: 30000 });
  if (!data?.success) throw new Error(data?.message ?? "Could not load the members.");
  return data.clients as any[];
}
