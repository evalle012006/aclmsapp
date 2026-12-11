// Shared loan application logic for the web Add Loan page and the staff mobile app.
// Pieces of AddLoanPage.js (components/transactions/loan-application) moved here as they
// are, so the app builds the same loan and runs the same checks. The app copies this
// folder with `npm run sync:lms` (aclmsapp/scripts/sync-lms-engine.mjs).
//
// Switch: NEXT_PUBLIC_LOAN_ENGINE=shared makes the web Add Loan page build a NEW loan with
// buildNewLoan below (the same code the app uses). Unset, the page keeps its own copy.
// Editing a loan always stays in the page.
export const isSharedLoanEngine = () => process.env.NEXT_PUBLIC_LOAN_ENGINE === 'shared';
export { initialDateOfRelease, dateOfReleaseRange } from './release-dates';
export { clientListParams, mapClientList, mapComakerList, groupListParams, mapGroupList, slotOptions } from './lists';
export { defaultMcbu, groupLeaderMcbu, nextPnNumber, isPlaceholder, guarantorFromClient, guarantorFromLaf, latestPromotedLaf } from './form-defaults';
export { checkLoanHistory, ciBlockMessage, ciBanner } from './checks';
export { buildNewLoan, loanFormErrors, comakerWarning, guarantorFlagAction } from './new-loan';
