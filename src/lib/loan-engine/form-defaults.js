// AddLoanPage: default MCBU, group-leader MCBU, PN number, guarantor prefill.
import moment from 'moment';

// Treat legacy placeholder values as empty
export const isPlaceholder = (v) => !v || v.trim() === '.' || v.trim() === '-';

// Standard weekly -> prefill the minimum. Accelerated/daily -> 0 (no minimum).
export function defaultMcbu(occurence, scheduleType, transactionSettings) {
    return (occurence === 'weekly' && scheduleType === 'standard')
        ? (transactionSettings?.minWeeklyMcbuCollection || 0)
        : 0;
}

// handleClientIdChange: a group leader starts at the GL minimum. null = leave as is.
export function groupLeaderMcbu(occurence, transactionSettings) {
    const glMin = occurence === 'weekly'
        ? transactionSettings?.minWeeklyMcbuWithdrawalGL
        : transactionSettings?.minDailyMcbuWithdrawalGL;
    return glMin != null ? glMin : null;
}

// getLastPNNumber: res is the get-last-pn-number-by-branch answer.
export function nextPnNumber(res, branchCode, currentDate) {
    const nextNum  = res.data?.length > 0 ? res.data[0].maxNumber + 1 : 1;
    return `${branchCode}-${moment(currentDate).format('MM-DD')}-${nextNum.toString().padStart(3, '0')}`;
}

// "Auto-fill Guarantor from client (add mode only)": fields to set when the form's
// guarantor first name is still empty. Returns null when nothing should change.
export function guarantorFromClient(currentValues, selectedClientObj) {
    if (!isPlaceholder(currentValues.guarantorFirstName)) return null;
    return {
        guarantorFirstName:   isPlaceholder(selectedClientObj.guarantorFirstName) ? '' : selectedClientObj.guarantorFirstName,
        guarantorMiddleName:  isPlaceholder(selectedClientObj.guarantorMiddleName) ? '' : selectedClientObj.guarantorMiddleName,
        guarantorLastName:    isPlaceholder(selectedClientObj.guarantorLastName) ? '' : selectedClientObj.guarantorLastName,
        guarantorBirthDate:   selectedClientObj.guarantorBirthDate   || '',
        guarantorCivilStatus: selectedClientObj.guarantorCivilStatus || '',
        guarantorBusiness:    selectedClientObj.guarantorBusiness    || '',
        guarantorDailyIncome: selectedClientObj.guarantorDailyIncome || '',
        guarantorAddress:     selectedClientObj.guarantorAddress || selectedClientObj.address || '',
    };
}

// handleClientIdChange (reloan / pending client): the latest promoted LAF of laf/applications/list.
export function latestPromotedLaf(applications) {
    return (applications || [])
        .filter(a => a.status === 'promoted')
        .sort((a, b) =>
            new Date(b.promotedAt || b.submittedAt || 0) -
            new Date(a.promotedAt || a.submittedAt || 0)
        )[0] || null;
}

// ...and the guarantor fields it overrides.
export function guarantorFromLaf(latestApp) {
    const out = {};
    if (!latestApp) return out;
    if (latestApp.guarantorFirstName && !isPlaceholder(latestApp.guarantorFirstName)) out.guarantorFirstName = latestApp.guarantorFirstName;
    if (latestApp.guarantorLastName && !isPlaceholder(latestApp.guarantorLastName))   out.guarantorLastName  = latestApp.guarantorLastName;
    if (latestApp.guarantorBirthDate)   out.guarantorBirthDate   = latestApp.guarantorBirthDate;
    if (latestApp.guarantorCivilStatus) out.guarantorCivilStatus = latestApp.guarantorCivilStatus;
    if (latestApp.guarantorBusiness)    out.guarantorBusiness    = latestApp.guarantorBusiness;
    if (latestApp.guarantorDailyIncome) out.guarantorDailyIncome = latestApp.guarantorDailyIncome;
    if (latestApp.guarantorAddress)     out.guarantorAddress     = latestApp.guarantorAddress;
    return out;
}
