import { classifyMember, memberPayload, searchCached } from "@/utils/laf-existing";

const ana = { _id: "c1", firstName: "Ana", lastName: "Cruz", loans: [{ _id: "L1", slotNo: 4, status: "active", loanCycle: 2 }], governmentIdType: "sss", governmentIdNumber: "****1234" };
const ben = { _id: "c2", firstName: "Ben", lastName: "Dela Cruz", loans: [{ _id: "L2", slotNo: 7, status: "completed", loanCycle: 1 }] };

describe("searchCached", () => {
  it("matches part of the last name, any case", () => expect(searchCached([ana, ben], "cruz").map((c) => c._id)).toEqual(["c1", "c2"]));
  it("narrows by slot", () => expect(searchCached([ana, ben], "cruz", "7").map((c) => c._id)).toEqual(["c2"]));
  it("NEGATIVE: nothing cached (Prepare for field not done)", () => expect(searchCached(null, "cruz")).toEqual([]));
  it("NEGATIVE: an empty name finds nobody", () => expect(searchCached([ana], "  ")).toEqual([]));
  it("NEGATIVE: a wrong slot finds nobody", () => expect(searchCached([ana], "cruz", "9")).toEqual([]));
});

describe("classifyMember", () => {
  it("active loan -> reloan with its slot and loan id", () => {
    expect(classifyMember(ana)).toMatchObject({ clientType: "reloan", loanId: "L1", slotNo: 4, needsId: false });
  });
  it("completed loan -> pending; no ID on record -> ID photos needed", () => {
    expect(classifyMember(ben)).toMatchObject({ clientType: "pending", loanId: "L2", needsId: true });
  });
  it("NEGATIVE: both active and completed is refused", () => {
    expect(classifyMember({ ...ana, loans: [...ana.loans, ben.loans[0]] })).toHaveProperty("error");
  });
  it("NEGATIVE: no usable loan is refused", () => {
    expect(classifyMember({ ...ana, loans: [{ _id: "x", slotNo: 1, status: "offset" }] })).toHaveProperty("error");
  });
});

it("payload carries the member ids for /v2/laf/sync", () => {
  const m = classifyMember(ana) as any;
  expect(memberPayload(m)).toMatchObject({ clientType: "reloan", existingClientId: "c1", existingLoanId: "L1", lastName: "Cruz" });
});
