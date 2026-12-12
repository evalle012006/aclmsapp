import { api } from "./api";
import { postSave } from "./lor";

// BM loan approval, same endpoints and payloads as the web's v2 Loan Application page
// (lms hooks/useLoanApproval.js + lib/loan-approval-client.js).
const base = "/v2/transactions/loans/";

export type ApprovalTab = "ldf" | "application";

export async function listApprovalLoans(params: { tab: ApprovalTab; branchId?: string; page?: number }) {
  const { data } = await api.get(base + "list-paginated", {
    params: { tab: params.tab, branchId: params.branchId, page: params.page ?? 1, limit: 50, withCounts: 1 },
    timeout: 30000,
  });
  if (!data?.success) throw new Error(data?.message ?? "Could not load the loans.");
  return data as { loans: any[]; pagination: any; tabCounts?: Record<string, { count: number; amount: number }> };
}

export async function approvalContext(loanIds: string[]) {
  const { data } = await api.post(base + "approval-context", { loanIds }, { timeout: 30000 });
  if (!data?.success) throw new Error(data?.message ?? "Could not check which loans can be approved.");
  return data as { currentDate: string; context: Record<string, { blockers: { message: string }[]; finalBlockers?: { message: string }[]; transactionClosed?: boolean }> };
}

export async function approvalRows(loanIds: string[], origin?: ApprovalTab) {
  const { data } = await api.post(base + "approval-rows", { loanIds, origin }, { timeout: 30000 });
  if (!data?.success) throw new Error(data?.message ?? "Could not load the selected loans.");
  return data as { currentDate: string; rows: any[]; gates: Record<string, any>; blockers: Record<string, { message: string }[]>; missing: string[] };
}

// Writes carry a request id (lms request_receipts): a resend after a lost answer is done once.
export const approveByBatch = (body: any, requestId: string) => postSave(base + "approve-by-batch", body, requestId, 60000);
export const ldfUnapprove = (loanIds: string[], requestId: string) => postSave(base + "ldf-unapprove", { loanIds }, requestId, 30000);
export const rejectLoan = (body: any, requestId: string) => postSave(base + "reject", body, requestId, 30000);
