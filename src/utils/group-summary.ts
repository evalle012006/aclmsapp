// Per-group summary for the Collection tab (doc: "Loan Officer View (per group)").
//
// PORTED from lms src/components/transactions/ViewCashCollection.js
// (getCashCollections), limited to the columns the doc asks for. The web
// computes these in the browser from get-all-loans-per-group-v2, so if that
// logic changes there, change it here too. Long term this belongs in an lms
// endpoint so both apps share one copy.

type Num = number | null | undefined;
const n = (v: Num) => (typeof v === "number" && !Number.isNaN(v) ? v : 0);

export interface RawGroupRow {
  _id: string;
  name: string;
  groupNo?: number;
  day?: string;
  occurence?: "daily" | "weekly";
  origin?: string;
  loans: any[];
  activeLoans: any[];
  cashCollections: any[];
  currentRelease: any[];
  transferGiverDetails: any[];
  transferReceivedDetails: any[];
}

export interface GroupSummary {
  groupId: string;
  group: string;
  groupNo?: number;
  activeClients: number;
  activeBorrowers: number;
  mcbu: number;
  csf: number;
  totalReleases: number;
  totalLoanBalance: number;
  status: "pending" | "closed" | "-";
  isDraft: boolean;
  hasData: boolean;
}

// `isPastDate` is the web's `filter` flag: a date other than the system date.
export function summarizeGroups(rows: RawGroupRow[], isPastDate: boolean): GroupSummary[] {
  return rows.filter((r) => r?.origin !== "automation-trf").map((cc) => summarizeGroup(cc, isPastDate));
}

function summarizeGroup(cc: RawGroupRow, isPastDate: boolean): GroupSummary {
  const s: GroupSummary = {
    groupId: cc._id,
    group: cc.name,
    groupNo: cc.groupNo,
    activeClients: 0,
    activeBorrowers: 0,
    mcbu: 0,
    csf: 0,
    totalReleases: 0,
    totalLoanBalance: 0,
    status: "-",
    isDraft: false,
    hasData: false,
  };

  const cc0 = cc.cashCollections?.[0];
  let groupStatus: "pending" | "closed" = "pending";
  if (cc0?.groupStatusArr?.length > 0) {
    if (!cc0.groupStatusArr.some((st: string) => st === "pending")) groupStatus = "closed";
    if (cc0.hasDraftsArr?.some((d: boolean) => d === true)) s.isDraft = true;
  }
  // NOTE: the web also forces "closed" on weekends/holidays for today's view;
  // the app doesn't load the holiday calendar yet.

  if (!isPastDate) {
    const loan0 = cc.loans?.[0];
    if (loan0) {
      s.hasData = true;
      s.status = groupStatus;
      s.totalReleases = n(loan0.totalRelease);
      s.totalLoanBalance = n(loan0.totalLoanBalance);
      s.mcbu = n(loan0.mcbu);
      s.csf = n(loan0.csf);
    }
    const al0 = cc.activeLoans?.[0];
    if (al0) {
      s.hasData = true;
      s.activeClients = n(al0.activeClients);
      s.activeBorrowers = n(al0.activeBorrowers);
    }
    if (cc0) {
      s.hasData = true;
      if (n(cc0.mcbu) > 0) s.mcbu = cc0.mcbu;
      if (n(cc0.csf) > 0) s.csf = cc0.csf;
      if (n(cc0.transferredAmountRelease) > 0) s.totalReleases += cc0.transferredAmountRelease;
      if (n(cc0.transferredLoanBalance) > 0) s.totalLoanBalance += cc0.transferredLoanBalance;
      if (n(cc0.transferMCBU) > 0) s.mcbu -= cc0.transferMCBU;
      if (n(cc0.transfer) > 0) {
        s.activeBorrowers -= cc0.transfer;
        s.activeClients -= cc0.transfer;
      }
    }
    const cr0 = cc.currentRelease?.[0];
    if (cr0) {
      s.hasData = true;
      const totalCurrentRelease = n(cr0.noOfCurrentRelease);
      if (s.status === "-") {
        s.activeClients = n(cr0.newCurrentRelease);
        s.status = "closed";
      }
      if (s.activeClients == 0 && (s.activeBorrowers > 0 || totalCurrentRelease > 0)) {
        s.activeClients = totalCurrentRelease;
        s.status = "closed";
      }
    }
  } else if (cc0) {
    s.hasData = true;
    s.status = groupStatus;
    s.activeClients = n(cc0.activeClients);
    s.activeBorrowers = n(cc0.activeBorrowers);
    s.totalReleases = n(cc0.totalRelease);
    s.totalLoanBalance = n(cc0.totalLoanBalance);
    s.mcbu = n(cc0.mcbu);
    s.csf = n(cc0.csf);
  }

  for (const giver of cc.transferGiverDetails ?? []) {
    if (isPastDate) {
      s.activeClients -= 1;
      if (giver.status !== "completed") s.activeBorrowers -= 1;
    }
    s.mcbu -= n(giver.mcbu);
    s.csf -= n(giver.csf);
    s.totalReleases -= n(giver.amountRelease);
    s.totalLoanBalance -= n(giver.loanBalance);
  }

  for (const rcv of cc.transferReceivedDetails ?? []) {
    if (rcv.status === "pending") continue;
    if (!isPastDate) {
      s.activeClients += 1;
      if (rcv.status !== "completed") s.activeBorrowers += 1;
      s.mcbu += n(rcv.mcbu);
      s.csf += n(rcv.csf);
      s.totalReleases += n(rcv.amountRelease);
      s.totalLoanBalance += n(rcv.loanBalance);
    } else if (rcv.status === "tomorrow") {
      s.totalReleases += n(rcv.amountRelease);
      s.totalLoanBalance += n(rcv.loanBalance);
    }
  }

  if ((cc.transferGiverDetails?.length ?? 0) > 0 || (cc.transferReceivedDetails?.length ?? 0) > 0) {
    s.activeClients = Math.max(s.activeClients, 0);
    s.activeBorrowers = Math.max(s.activeBorrowers, 0);
  }
  return s;
}
