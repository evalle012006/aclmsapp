import { canSelectForRevert, checkRevert, showRevertSelect, type SheetState } from "@/utils/lor-sheet";

const sheet = (rep: number, data: any[] = [], closed = false) =>
  ({ currentUser: { role: { rep } }, data, groupSummaryIsClose: closed } as unknown as SheetState);
const row = (o: any = {}) => ({ _id: "cc1", clientId: "c1", fullName: "Ana", status: "active", loanCycle: 1, ...o });

describe("who can see the revert checkboxes", () => {
  it("a BM can on an open group", () => expect(showRevertSelect(sheet(3))).toBe(true));
  it("NEGATIVE: a BM cannot once the group is closed", () => expect(showRevertSelect(sheet(3, [], true))).toBe(false));
  it("NEGATIVE: an LO cannot when no BM revert exists", () => expect(showRevertSelect(sheet(4, [row()]))).toBe(false));
  it("anyone above the BM can once a BM revert exists", () => expect(showRevertSelect(sheet(2, [row({ bmRevertCount: 1 })], true))).toBe(true));
});

describe("which rows can be picked", () => {
  it("a normal saved row", () => expect(canSelectForRevert(sheet(3), row())).toBe(true));
  it("NEGATIVE: the totals row", () => expect(canSelectForRevert(sheet(3), row({ status: "totals" }))).toBe(false));
  it("NEGATIVE: an empty slot", () => expect(canSelectForRevert(sheet(3), row({ clientId: null }))).toBe(false));
  it("NEGATIVE: a transferred client", () => expect(canSelectForRevert(sheet(3), row({ transferStr: "TOR" }))).toBe(false));
  it("NEGATIVE: a BM cannot pick a row a BM already reverted", () => expect(canSelectForRevert(sheet(3), row({ bmRevertCount: 1 }))).toBe(false));
  it("an AM can pick a row a BM already reverted", () => expect(canSelectForRevert(sheet(2), row({ bmRevertCount: 1 }))).toBe(true));
});

describe("checkRevert before calling lms", () => {
  it("passes for a saved row", () => expect(checkRevert(sheet(3), [row()])).toBeNull());
  it("NEGATIVE: nothing selected", () => expect(checkRevert(sheet(3), [])).toMatch(/No row/));
  it("NEGATIVE: BM on an already BM-reverted row", () => expect(checkRevert(sheet(3), [row({ bmRevertCount: 1 })])).toMatch(/higher-level/));
  it("NEGATIVE: a row with no saved transaction", () => expect(checkRevert(sheet(3), [row({ _id: undefined })])).toMatch(/no saved transaction/));
  it("NEGATIVE: the new loan is already approved", () => expect(checkRevert(sheet(3), [row({ status: "tomorrow", loanCycle: 2 })])).toMatch(/already approved/));
});
