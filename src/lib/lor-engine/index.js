// Shared LOR (group collection sheet) logic for the web pages and the staff mobile app.
//
// Switch: NEXT_PUBLIC_LOR_ENGINE=shared makes the daily/weekly LOR pages build their rows
// with this module. Unset (default) keeps the pages' inline code. Remove the inline code
// once the shared path has run in production without differences.
export { buildDailyLorRows } from './daily-rows';
export { buildWeeklyLorRows } from './weekly-rows';
export { validateDailyLor, buildDailySavePayload } from './daily-save';
export { validateWeeklyLor, buildWeeklySavePayload } from './weekly-save';
export { createDailyTotals } from './daily-totals';
export { createWeeklyTotals } from './weekly-totals';
export { createDailyEntry } from './daily-entry';
export { createWeeklyEntry } from './weekly-entry';
export { getMinMcbuHelpers } from './min-mcbu';
export { rowEditSig, onlyInterestChanged } from './row-sig';
export { confirmCloseAccount, cancelCloseAccount, canOffsetUseMcbu, offsetUseMcbu } from './close-account';
export { showMcbuWithdrawalAction, checkStartMcbuWithdrawal, mcbuWithdrawalLimits, validateMcbuWithdrawal, buildMcbuWithdrawalRequest } from './mcbu-withdrawal';
export { checkPaymentField } from './field-check';
export { lmsLorDeps } from './lms-deps';

export const isSharedLorEngine = () => process.env.NEXT_PUBLIC_LOR_ENGINE === 'shared';
