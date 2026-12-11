// Shared loan application logic for the web Add Loan page and the staff mobile app.
// Pieces of AddLoanPage.js (components/transactions/loan-application) moved here as they
// are, so the app builds the same loan and runs the same checks. The app copies this
// folder with `npm run sync:lms` (aclmsapp/scripts/sync-lms-engine.mjs).
export { initialDateOfRelease, dateOfReleaseRange } from './release-dates';
export { clientListParams, mapClientList, mapComakerList, groupListParams, mapGroupList, slotOptions } from './lists';
export { defaultMcbu, groupLeaderMcbu, nextPnNumber, isPlaceholder, guarantorFromClient, guarantorFromLaf, latestPromotedLaf } from './form-defaults';
export { checkLoanHistory, ciBlockMessage, ciBanner } from './checks';
export { buildNewLoan, loanFormErrors, comakerWarning, guarantorFlagAction } from './new-loan';
