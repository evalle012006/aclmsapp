import { api } from "./api";
import { SaveRefused, postSave } from "./lor";

// Calls behind the Add Loan Application screen. Same endpoints and parameters as the
// lms web page transactions/loan-applications/add (components/.../AddLoanPage.js).

const get = async (url: string, params?: Record<string, any>) => (await api.get(url, { params })).data;

export const listLoanOfficers = (branchCode: string) => get("/v2/users/list", { branchCode });
export const listGroups = (params: Record<string, any>) => get("/v2/groups/list-by-group-occurence", params);
export const listClients = (params: Record<string, any>) => get("/v2/clients/list", params);
export const listComakers = (groupId: string, excludeClientId: string | null) =>
  get("/v2/clients/list", { mode: "view_comakers_by_group", groupId, excludeClientId: excludeClientId || "" });
export const getLoStatus = (loId: string, currentDate: string) =>
  get("/v2/transactions/cash-collections/get-lo-status", { loId, currentDate });
export const getLatestCi = (clientId: string) => get("/v2/laf/ci/latest", { clientId });
export const getPromotedLafs = (clientId: string) =>
  get("/v2/laf/applications/list", { existingClientId: clientId, status: "promoted" });
export const getLastPn = (branchId: string, currentDate: string) =>
  get("/v2/transactions/loans/get-last-pn-number-by-branch", { branchId, currentDate });
export const checkPn = (branchId: string, pnNumber: string, currentDate: string) =>
  get("/v2/transactions/loans/check-existing-pn-number-by-branch", { branchId, pnNumber, currentDate });
export const checkComaker = (groupId: string, coMakerId: string, clientId: string | null) =>
  get("/v2/transactions/loans/check-comaker", { groupId, coMakerId, ...(clientId ? { clientId } : {}) });
export const checkGuarantor = (params: Record<string, any>) => get("/v2/transactions/loans/check-guarantor", params);
export const flagGuarantor = (loanId: string) =>
  api.post("/v2/transactions/loans/clear-guarantor-flag", { loanId, action: "flag" });
export const listPendingLoans = (params: Record<string, any>) => get("/v2/transactions/loans/list", params);

// Same as the web: /api/upload stores the file and answers with its storage key.
export async function uploadPhoto(uri: string, origin: string, uuid: string): Promise<string> {
  const fd = new FormData();
  fd.append("file", { uri, name: `${origin}-${Date.now()}.jpg`, type: "image/jpeg" } as any);
  fd.append("origin", origin);
  fd.append("uuid", uuid);
  const { data } = await api.post("/upload", fd, { headers: { "Content-Type": "multipart/form-data" }, timeout: 60000 });
  if (!data?.fileKey) throw new Error("The upload returned no file key.");
  return data.fileKey as string;
}

// The save itself, with one request id per loan so a resend after a lost answer does not
// add the loan twice (lms keeps the first answer).
export async function saveLoan(payload: any, requestId: string) {
  const res = await postSave("/v2/transactions/loans/save", payload, requestId, 60000);
  if (res?.error) throw new SaveRefused(res.message ?? "The loan was not saved.");
  if (!(res?.success || res?.loan)) throw new SaveRefused(res?.message ?? "The loan was not saved.");
  return res;
}

// Public LAF: the group's QR that a client scans to fill in the application
// (web: Groups page, ViewByGroups handleQR). The server logs GROUP_QR_GENERATED.
export const generateGroupQr = async (groupId: string) => (await api.post("/v2/groups/generate-qr", { groupId })).data;

// Balik: branches for the client's old branch, and offset clients (web: OffsetClientTable).
export const listBranches = () => get("/v2/branches/list", {});
export const listOffsetClients = (params: Record<string, any>) => get("/v2/clients/list-offset-paginated", params);
