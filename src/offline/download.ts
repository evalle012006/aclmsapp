import { getLafMembers, getLoGroups, getGroupSummaries, getSystemDate } from "@/services/collection";
import { getGroup, getGroupCollection, getLorSettings, type LorMode } from "@/services/lor";
import type { StaffUser } from "@/types/api";
import { putSnap } from "./snapshot";

// "Prepare for field": download what the LO needs offline, with the same keys the screens read.
export async function downloadForField(user: StaffUser, onProgress?: (done: number, total: number) => void) {
  const mode = (user.transactionType ?? "daily") as LorMode;
  const settings = await getLorSettings(user.designatedBranchId);
  await putSnap(`settings:${user.designatedBranchId}`, settings);
  const systemDate = await getSystemDate();
  await putSnap("system-date", systemDate);
  const groups = await getLoGroups(user._id, mode);
  await putSnap(`lo-groups:${user._id}:${mode}`, groups);
  const ids = groups.map((g) => g._id);
  if (ids.length) {
    const summaries = await getGroupSummaries({ groupIds: ids, date: systemDate, systemDate, mode });
    await putSnap(`summaries:${JSON.stringify(ids)}:${systemDate}:${mode}`, summaries);
  }
  let done = 0;
  for (const g of groups) {
    const [group, coll] = await Promise.all([
      getGroup(g._id),
      getGroupCollection({ groupId: g._id, mode, date: settings.currentDate, type: "current" }),
    ]);
    await putSnap(`group:${g._id}`, group);
    await putSnap(`coll:${g._id}:${mode}:${settings.currentDate}:current`, coll);
    // Members for the offline LAF (reloan / pending): only groups with a valid QR; optional.
    const qr = g as unknown as { qrToken?: string; qrExpiresAt?: string };
    if (qr.qrToken && qr.qrExpiresAt && new Date(qr.qrExpiresAt).getTime() > Date.now()) {
      await getLafMembers(g._id, qr.qrToken).then((m) => putSnap(`laf-members:${g._id}`, m)).catch(() => undefined);
    }
    onProgress?.(++done, groups.length);
  }
  return { groups: groups.length, date: settings.currentDate };
}
