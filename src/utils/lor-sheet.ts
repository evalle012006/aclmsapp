import moment from "moment";
import * as engine from "@/lib/lor-engine";
import { LOR_DAILY_REMARKS, LOR_WEEKLY_REMARKS } from "@/lib/constants";
import { formatPricePhp } from "@/lib/utils";
import type { LorMode } from "@/services/lor";

// Thin bridge to the shared lms LOR engine (src/lib is synced from lms; do not edit it here).
// It plays the role of the web page's React state: the same ctx objects the web pages
// pass when NEXT_PUBLIC_LOR_ENGINE=shared.

const E: any = engine;
const deps = E.lmsLorDeps;

export type Row = Record<string, any>;
export interface RemarkOption {
  label: string;
  value: string;
}

export const remarksFor = (mode: LorMode): RemarkOption[] => (mode === "daily" ? LOR_DAILY_REMARKS : LOR_WEEKLY_REMARKS);

// Page state the engine reads or changes (web: editMode, prevDraft, hasGroupLeader, ...).
export interface SheetState {
  mode: LorMode;
  date: string; // date shown
  currentDate: string; // LMS system date
  currentTime: string;
  currentUser: any;
  currentGroup: any;
  transactionSettings: any;
  csfEnabled: boolean;
  last5DaysOfTheMonth: string[];
  isWeekend: boolean;
  isHoliday: boolean;
  editMode: boolean;
  groupSummaryIsClose: boolean;
  hasGroupLeader: boolean;
  hasDraft: boolean;
  prevDraft: boolean;
  loan: any;
  groupClients: Row[]; // rows before blank slots / totals (web: redux cashCollectionGroup)
  data: Row[]; // rows shown (web: data)
}

// date-utils.getLastFiveWeekdaysOfMonth from lms.
export function lastFiveWeekdays(date: string, holidays: string[]): string[] {
  const out: string[] = [];
  const day = moment(date).endOf("month");
  while (out.length < 5) {
    if (day.day() !== 0 && day.day() !== 6 && !holidays.includes(day.format("MM-DD"))) out.push(day.format("YYYY-MM-DD"));
    day.subtract(1, "days");
  }
  return out.sort();
}

export const dayNameOf = (s: SheetState) => moment(s.date || s.currentDate).format("dddd").toLowerCase();
const isFilter = (s: SheetState) => s.date !== s.currentDate;
const dateFilter = (s: SheetState) => (isFilter(s) ? s.date : null);

const baseCtx = (s: SheetState) => ({
  currentDate: s.currentDate,
  currentTime: s.currentTime,
  currentUser: s.currentUser,
  currentGroup: s.currentGroup,
  prevDraft: s.prevDraft,
  editMode: s.editMode,
  csfEnabled: s.csfEnabled,
  transactionSettings: s.transactionSettings,
  hasGroupLeader: s.hasGroupLeader,
  dayName: dayNameOf(s),
  last5DaysOfTheMonth: s.last5DaysOfTheMonth,
});

// web: useEffect on groupClients -> addBlankAndTotal
export function withTotals(s: SheetState, clients: Row[]): Row[] {
  const ctx = {
    currentGroup: s.currentGroup,
    currentDate: s.currentDate,
    dateFilter: dateFilter(s),
    filter: isFilter(s),
    hasGroupLeader: s.hasGroupLeader,
    csfEnabled: s.csfEnabled,
    transactionSettings: s.transactionSettings,
  };
  const copy = JSON.parse(JSON.stringify(clients));
  return s.mode === "daily"
    ? E.createDailyTotals(ctx, deps).addBlankAndTotal(copy)
    : E.createWeeklyTotals(ctx, deps).addBlankAndTotal(isFilter(s), copy);
}

// web: loadCashCollections, shared branch, then finishLorLoad.
export function buildRows(s: SheetState, response: any): SheetState {
  const type = isFilter(s) ? "filter" : "current";
  const ctx: any = {
    date: isFilter(s) ? s.date : undefined,
    type,
    currentDate: s.currentDate,
    csfEnabledNow: s.csfEnabled,
    transactionSettings: s.transactionSettings,
    loanState: s.loan,
  };
  let built;
  if (s.mode === "daily") {
    built = E.buildDailyLorRows(response, ctx, deps);
  } else {
    built = E.buildWeeklyLorRows(response, { ...ctx, dayName: dayNameOf(s), isWeekend: s.isWeekend, isHoliday: s.isHoliday }, deps);
  }
  const fx = built.effects ?? {};
  let next: SheetState = { ...s };
  for (const k of ["editMode", "groupSummaryIsClose", "hasGroupLeader", "hasDraft", "prevDraft"] as const) {
    if (k in fx) (next as any)[k] = fx[k];
  }
  // finishLorLoad: no entries before 8 AM (LMS time).
  if (s.currentTime && parseInt(moment(s.currentTime, "h:mm:ss A").format("HH"), 10) < 8) {
    next.editMode = false;
    next.groupSummaryIsClose = true;
  }
  next.groupClients = built.rows;
  next.data = withTotals(next, built.rows);
  return next;
}

export type EntryType = "amount" | "mcbuCol" | "csfCol" | "remarks";

export interface EntryOutcome {
  state: SheetState;
  messages: { level: string; text: string }[];
  // Close/Offset: the web's "Close Account Remarks" dialog opens for this row.
  closeLoan?: Row;
  // Steps the web finishes in a dialog the app does not have yet (MCBU withdrawal).
  needsWeb?: string;
}

// web: dispatch(setCashCollectionGroup(list)) -> useEffect re-adds blank slots and totals
export function applyRows(s: SheetState, rows: Row[]): SheetState {
  const next: SheetState = { ...s, groupClients: rows };
  next.data = withTotals(next, rows);
  return next;
}

// web: handlePaymentCollectionChange -> applyLorEntryResult
export function changeEntry(s: SheetState, index: number, type: EntryType, value: any): EntryOutcome {
  const ctx = {
    data: s.data,
    currentDate: s.currentDate,
    currentGroup: s.currentGroup,
    transactionSettings: s.transactionSettings,
    csfEnabled: s.csfEnabled,
    hasGroupLeader: s.hasGroupLeader,
    prevDraft: s.prevDraft,
    last5DaysOfTheMonth: s.last5DaysOfTheMonth,
    dateFilter: dateFilter(s),
    filter: isFilter(s),
  };
  const entry = s.mode === "daily" ? E.createDailyEntry(ctx, deps) : E.createWeeklyEntry(ctx, deps);
  const result = entry.change(s.data, index, type, value);
  const fx = result.effects ?? {};
  if (fx.showMcbuWithdrawalDrawer) {
    return { state: s, messages: result.messages, needsWeb: "MCBU withdrawals are not in the app yet. Please do them on the LMS website." };
  }
  let next: SheetState = { ...s };
  if ("editMode" in fx) next.editMode = fx.editMode;
  if ("loan" in fx) next.loan = fx.loan;
  if (result.data) next = applyRows(next, result.data);
  return { state: next, messages: result.messages, closeLoan: fx.showRemarksModal ? fx.closeLoan : undefined };
}

// web: handlePaymentValidation (onBlur of the MCBU / CSF field)
export function checkField(s: SheetState, index: number, col: "mcbuCol" | "csfCol", value: string): { state: SheetState; message: string | null } {
  const ctx = { csfEnabled: s.csfEnabled, transactionSettings: s.transactionSettings, last5DaysOfTheMonth: s.last5DaysOfTheMonth, currentDate: s.currentDate };
  const r = E.checkPaymentField(s.mode, s.data, index, col, value, ctx, deps);
  return { state: applyRows(s, r.data), message: r.message };
}

// The web's Close Account Remarks dialog (lms lor-engine/close-account.js).
export function confirmClose(s: SheetState, closeLoan: Row, remarks: string): { state: SheetState; error: string | null } {
  const r = E.confirmCloseAccount(s.data, closeLoan, remarks);
  return r.error ? { state: s, error: r.error } : { state: applyRows(s, r.data), error: null };
}
export const cancelClose = (s: SheetState, closeLoan: Row) => applyRows(s, E.cancelCloseAccount(s.data, closeLoan));
export const canOffsetUseMcbu = (closeLoan: Row) => !!E.canOffsetUseMcbu(closeLoan);
export const offsetUseMcbu = (closeLoan: Row, checked: boolean) =>
  E.offsetUseMcbu(closeLoan, checked) as { checked: boolean; remarks?: string; error?: string };

// MCBU/CSF withdrawal (lms lor-engine/mcbu-withdrawal.js)
export interface WithdrawalLimits {
  isGroupLeader: boolean;
  minRetain: number;
  mcbu: number;
  csf: number;
  maxMcbu: number;
  maxCsf: number;
  allowedCsf: boolean;
}
const wdCtx = (s: SheetState) => ({ transactionSettings: s.transactionSettings, currentDate: s.currentDate, last5DaysOfTheMonth: s.last5DaysOfTheMonth });
export const showWithdrawal = (s: SheetState, cc: Row) =>
  !!E.showMcbuWithdrawalAction(cc, { filter: isFilter(s), currentDate: s.currentDate, last5DaysOfTheMonth: s.last5DaysOfTheMonth });
export const startWithdrawal = (s: SheetState, cc: Row): string | null => E.checkStartMcbuWithdrawal(s.mode, cc, wdCtx(s));
export const withdrawalLimits = (s: SheetState, cc: Row): WithdrawalLimits => E.mcbuWithdrawalLimits(cc, wdCtx(s));
export const validateWithdrawal = (amounts: { mcbuAmount: string; csfAmount: string }, limits: WithdrawalLimits): string | null =>
  E.validateMcbuWithdrawal(amounts, limits, formatPricePhp);
export const withdrawalRequest = (s: SheetState, cc: Row, amounts: { mcbuAmount: string; csfAmount: string }) =>
  E.buildMcbuWithdrawalRequest(cc, s.currentUser, s.currentDate, amounts);

export function validate(s: SheetState, draft: boolean): string[] {
  const fn = s.mode === "daily" ? E.validateDailyLor : E.validateWeeklyLor;
  return Array.from(fn(s.data, draft, baseCtx(s), deps) as Set<string>);
}

export function buildSave(s: SheetState, draft: boolean) {
  const fn = s.mode === "daily" ? E.buildDailySavePayload : E.buildWeeklySavePayload;
  return fn(s.data, draft, baseCtx(s), deps) as {
    interestOnlyRows: Row[];
    dataArr: Row[];
    save: boolean;
    prevDraftDate: string | null;
    cashCollection: any;
  };
}

// Same conditions as the web table's inputs (daily/weekly [uuid].js).
export interface EditRules {
  canTransact: boolean; // role, weekend, holiday, branch lock
}

const openForEntry = (cc: Row) => !cc?._id || cc?.reverted || cc.draft;

export function canEditAmount(s: SheetState, r: EditRules, cc: Row) {
  return (
    r.canTransact &&
    cc.status === "active" &&
    cc.remarks?.value !== "offset-matured-pd" &&
    !(cc.maturedPDPrevTransaction && cc.remarks?.value?.startsWith("offset")) &&
    s.editMode &&
    openForEntry(cc) &&
    !cc?.dcmc &&
    !cc?.mpdc &&
    !cc?.maturedPD &&
    (cc?.transferStr == null || cc?.transferStr == "-")
  );
}

export function canEditMcbu(s: SheetState, cc: Row) {
  return !!cc.allowMcbuCollection && !deps.isMaturedPdOffsetRow(cc) && s.editMode && openForEntry(cc) && !cc.disableMcbuCol;
}

export function canEditCsf(s: SheetState, r: EditRules, cc: Row) {
  const ts = s.transactionSettings ?? {};
  const allow =
    s.csfEnabled &&
    cc.groupLeader &&
    ((cc.mcbu >= ts.minDailyMcbuWithdrawalGL && cc.loanCycle == 1) || (cc.mcbu >= 2000 && cc.loanCycle > 1));
  return r.canTransact && cc.status === "active" && allow && !deps.isMaturedPdOffsetRow(cc) && s.editMode && openForEntry(cc) && !cc.disableCsfCol;
}

export function canEditRemarks(s: SheetState, r: EditRules, cc: Row) {
  const rv = cc.remarks?.value as string | undefined;
  return (
    r.canTransact &&
    !isFilter(s) &&
    (cc.status === "active" || cc.status === "completed") &&
    !s.groupSummaryIsClose &&
    (cc.draft ||
      s.editMode ||
      openForEntry(cc) ||
      (cc.status !== "tomorrow" && cc.status == "completed" && rv?.startsWith("reloaner")) ||
      rv?.startsWith("collection-") ||
      rv?.startsWith("offset-") ||
      (cc.status == "completed" && !rv)) &&
    (cc?.transferStr == null || cc?.transferStr == "-") &&
    (cc.remarks !== "-" || cc.status === "completed")
  );
}

// ---- Revert (web: showRevertSelect / row checkbox / handleNewRevert guards) ----

const repOf = (s: SheetState) => s.currentUser?.role?.rep ?? 0;

// BM may select rows (not while the group is closed); anyone may once a BM revert exists.
export const showRevertSelect = (s: SheetState) =>
  (repOf(s) === 3 || s.data.some((cc) => (cc.bmRevertCount || 0) >= 1)) && (repOf(s) < 3 || !s.groupSummaryIsClose);

export const canSelectForRevert = (s: SheetState, cc: Row) =>
  cc.status !== "totals" && !!cc.clientId && (cc.transferStr == null || cc.transferStr === "-") &&
  !(repOf(s) === 3 && (cc.bmRevertCount || 0) >= 1);

// Same checks the web runs before calling lms. lms is still the authority.
export function checkRevert(s: SheetState, selected: Row[]): string | null {
  if (selected.length === 0) return "No row(s) selected!";
  if (repOf(s) === 3) {
    const blocked = selected.filter((r) => (r.bmRevertCount || 0) >= 1);
    if (blocked.length) return `Already reverted by a branch manager: ${blocked.map((r) => r.fullName).join(", ")}. Only a higher-level manager can revert those.`;
  }
  const noRecord = selected.filter((r) => !r._id);
  if (noRecord.length) return `Cannot revert: no saved transaction for ${noRecord.map((r) => r.fullName).join(", ")}.`;
  const approvedNew = selected.filter((r) => r.status === "tomorrow" && Number(r.loanCycle) > 1);
  if (approvedNew.length) return `Cannot revert: the new loan is already approved for ${approvedNew.map((r) => r.fullName).join(", ")}. Contact an administrator.`;
  return null;
}
