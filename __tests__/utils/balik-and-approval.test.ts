import { resolveLoanCycle } from "@/lib/loan-cycle";
import { ciBanner } from "@/lib/loan-engine/checks";
import { clientListParams, slotOptions } from "@/lib/loan-engine/lists";
import { buildApplicationPayload, buildLdfPayload, buildRejectPayload } from "@/lib/loan-approval-client";

const mockPost = jest.fn();
jest.mock("@/services/api", () => ({ api: { post: (...a: any[]) => mockPost(...a), get: jest.fn() } }));
import { approveByBatch, ldfUnapprove, rejectLoan } from "@/services/approvals";

describe("Balik", () => {
  it("cycle restarts at 1 after an offset", () => {
    expect(resolveLoanCycle([{ status: "offset", loanCycle: 4, insertedDateTime: "2026-01-01" }])).toBe(1);
  });
  it("NEGATIVE: a completed loan continues the cycle (not Balik)", () => {
    expect(resolveLoanCycle([{ status: "completed", loanCycle: 4, insertedDateTime: "2026-01-01" }])).toBe(5);
  });
  it("pending and rejected loans are ignored when picking the latest", () => {
    expect(resolveLoanCycle([
      { status: "offset", loanCycle: 3, insertedDateTime: "2026-01-01" },
      { status: "reject", loanCycle: 9, insertedDateTime: "2026-06-01" },
    ])).toBe(1);
  });
  it("lists offset clients from the old branch and LO", () => {
    expect(clientListParams("offset", { rep: 4, currentUserId: "lo1", groupId: "g1", oldBranchId: "b0", oldLoId: "lo0" }))
      .toEqual({ mode: "view_offset", status: "offset", branchId: "b0", loId: "lo0", groupId: "g1" });
  });
  it("any slot 1-30 is offered for a Balik client", () => {
    const s = slotOptions({ group: { availableSlots: [3] }, offsetClient: { _id: "c" }, isEdit: false, clientType: "offset", fromCI: false, slotReadOnly: false, slotNo: null });
    expect(s).toHaveLength(30);
  });
  it("NEGATIVE: v2 branch without a new CI shows the Balik CI block", () => {
    expect(ciBanner({ ciChecking: false, ciStatus: { isBalik: true, hasCI: false }, clientType: "offset", clientFlowVersion: "v2" })?.title).toMatch(/Balik/);
  });
  it("non-v2 branch shows no CI banner", () => {
    expect(ciBanner({ ciChecking: false, ciStatus: { isBalik: true, hasCI: false }, clientType: "offset", clientFlowVersion: "v1" })).toBeNull();
  });
});

describe("approval payloads", () => {
  const loan = { _id: "L1", client: { groupLeader: true }, principalLoan: 5000 };
  it("LDF approve marks ldf origin and date", () => {
    expect(buildLdfPayload([loan], "2026-12-14")[0]).toMatchObject({ _id: "L1", ldfApproved: true, ldfApprovedDate: "2026-12-14", origin: "ldf" });
  });
  it("final approve makes the loan active", () => {
    expect(buildApplicationPayload([loan], "2026-12-14")[0]).toMatchObject({ status: "active", origin: "application", groupLeader: true, mispayment: 0 });
  });
  it("reject carries the reason and drops joined objects", () => {
    const p = buildRejectPayload({ ...loan, group: {}, branch: {} }, { userId: "bm1", currentDate: "2026-12-14", reason: "Incomplete papers" });
    expect(p).toMatchObject({ status: "reject", rejectReason: "Incomplete papers", insertedBy: "bm1" });
    expect(p.client).toBeUndefined();
    expect(p.group).toBeUndefined();
  });
});

describe("approval writes carry a request id (no double approval on resend)", () => {
  beforeEach(() => mockPost.mockReset());
  it.each([
    ["approve", () => approveByBatch([], "rid-1"), "approve-by-batch"],
    ["unapprove", () => ldfUnapprove(["L1"], "rid-1"), "ldf-unapprove"],
    ["reject", () => rejectLoan({}, "rid-1"), "reject"],
  ])("%s", async (_n, fn, path) => {
    mockPost.mockResolvedValue({ data: { success: true } });
    await (fn as any)();
    expect(mockPost.mock.calls[0][0]).toMatch(new RegExp(`${path}$`));
    expect(mockPost.mock.calls[0][2].headers["X-Request-Id"]).toBe("rid-1");
  });
  it("NEGATIVE: an lms refusal comes back as the answer, not thrown", async () => {
    mockPost.mockRejectedValue({ response: { status: 409, data: { success: false, message: "Group is locked" } } });
    expect(await rejectLoan({}, "rid-2")).toEqual({ success: false, message: "Group is locked" });
  });
  it("NEGATIVE: no answer is thrown (caller keeps the same id to retry)", async () => {
    mockPost.mockRejectedValue(Object.assign(new Error("Network Error"), { isAxiosError: true }));
    await expect(approveByBatch([], "rid-3")).rejects.toThrow("Network Error");
  });
});
