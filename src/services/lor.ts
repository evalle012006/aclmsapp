import { api } from "./api";

// Calls behind the group collection sheet (LOR). Same endpoints, parameters and
// order as the lms web pages transactions/{daily,weekly}-cash-collection/client/[uuid].js.

export type LorMode = "daily" | "weekly";

function ok(data: any, what: string) {
  if (!data?.success) throw new Error(data?.message ?? `Could not load ${what}.`);
  return data;
}

export interface LorSettings {
  currentDate: string;
  currentTime: string;
  transactionSettings: any;
  holidays: string[]; // "MM-DD"
  branch: any | null;
}

export async function getLorSettings(branchId?: string): Promise<LorSettings> {
  const [dateRes, txRes, holRes] = await Promise.all([
    api.get("/v2/settings/current-date"),
    api.get("/v2/settings/transactions"),
    api.get("/v2/settings/holidays/list"),
  ]);
  const currentDate = dateRes.data.currentDate as string;
  let branch = null;
  if (branchId) {
    const { data } = await api.get("/v2/branches", { params: { _id: branchId, date: currentDate } });
    branch = data?.success ? data.branch : null;
  }
  return {
    currentDate,
    currentTime: dateRes.data.currentTime as string,
    transactionSettings: ok(txRes.data, "transaction settings").transactions ?? {},
    holidays: (holRes.data?.holidays ?? []).map((h: any) => h.date as string),
    branch,
  };
}

export async function getGroup(groupId: string): Promise<any> {
  const { data } = await api.get("/v2/groups", { params: { _id: groupId } });
  return ok(data, "the group").group;
}

// Weekly only: the web makes sure today's rows exist before loading the sheet.
export async function preSaveCollections(groupId: string, currentDate: string, userId: string) {
  await api.post("/v2/transactions/cash-collections/pre-save-collections", {
    groupId,
    currentDate,
    currentUser: userId,
    mode: "single",
  });
}

export async function getGroupCollection(params: { groupId: string; mode: LorMode; date: string; type: "current" | "filter" }) {
  const [res, csf] = await Promise.all([
    api.get("/v2/transactions/cash-collections/get-loan-by-group-cash-collection", {
      params: { date: params.date, mode: params.mode, groupId: params.groupId, type: params.type },
      timeout: 30000,
    }),
    api
      .get("/v2/transactions/cash-collections/csf-config", { params: { groupId: params.groupId } })
      .then((r) => r.data)
      .catch(() => null),
  ]);
  // CSF config fails open (enabled), as on the web.
  const csfEnabled = csf?.success ? csf.csfEnabled !== false : true;
  return { response: ok(res.data, "the collection sheet"), csfEnabled };
}

// requestId: one per save. lms keeps the first answer for it, so sending the same save
// again (after a timeout or lost signal) can never post twice.
const withId = (requestId: string) => ({ headers: { "X-Request-Id": requestId } });

// A 409 from lms is an answer (refused), not a lost request.
export async function postSave(url: string, body: any, requestId: string, timeout: number) {
  try {
    const { data } = await api.post(url, body, { ...withId(requestId), timeout });
    return data;
  } catch (e: any) {
    if (e?.response?.data) return e.response.data;
    throw e;
  }
}

export async function saveMcbuInterest(currentDate: string, rows: { cashCollectionId: string; mcbuInterest: number }[], requestId: string) {
  return postSave("/v2/transactions/cash-collections/save-mcbu-interest", { currentDate, rows }, requestId, 30000);
}

// The web's saveCashCollectionWithRetry: check the LMS date first, then POST saveV2.
export async function saveCollection(cashCollection: any, requestId: string) {
  const { data: d } = await api.get("/v2/settings/current-date");
  if (d.currentDate !== cashCollection.currentDate) {
    throw new SaveRefused("The date has changed since you opened this sheet. Please reload before saving.");
  }
  const data = await postSave(
    "/v2/transactions/cash-collections/saveV2",
    { ...cashCollection, _clientTimestamp: new Date().toISOString(), _retryAttempt: 0 },
    requestId,
    60000
  );
  if (data?.error || !data?.success) throw new SaveRefused(data?.message ?? "Save failed.");
  return data;
}

// The withdrawal drawer's POST (status 'pending' until the Branch Manager approves).
export async function saveMcbuWithdrawal(body: any, requestId: string) {
  const data = await postSave("/v2/transactions/mcbu-withdrawal/save/", body, requestId, 30000);
  if (data?.error || !data?.success) throw new SaveRefused(data?.message ?? "The withdrawal could not be saved.");
  return data;
}

// lms answered and refused the save (as opposed to the request getting lost).
export class SaveRefused extends Error {}

// web: handleNewRevert -> POST rollback-transaction with the selected rows.
// lms may ask to confirm first (a pending new loan stays); the confirmed resend gets its own id.
export async function rollbackTransaction(rows: any[], confirmed: boolean, requestId: string) {
  const url = "/v2/transactions/cash-collections/rollback-transaction" + (confirmed ? "?confirmed=true" : "");
  return postSave(url, rows, requestId, 60000);
}
