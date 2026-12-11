// AddLoanPage handleSaveUpdate for a NEW loan (add mode), from the start of the function
// up to the uploads: the checks, the computed fields and the payload. Same order, same
// messages. Returns { error } where the page would toast.error and stop, else { values }.
// The caller then uploads the guarantor photo / ID, sets values.guarantorPhotoKey and
// values.guarantorIdPhotoKey, and posts values to transactions/loans/save.
// Edit mode stays in the page.
import moment from 'moment';
import { formatPricePhp } from '@/lib/utils';
import { validateDateOfRelease, ENFORCE_CI_DOR_VALIDATION } from '@/lib/date-utils';
import { resolveWeeklyScheduleType } from '@/lib/weekly-schedule';
import { ciBlockMessage } from './checks';

// The Formik/yup schema of the page, as plain checks. @returns {object} field -> message
export function loanFormErrors(values) {
    const e = {};
    if (!values.groupId) e.groupId = 'Please select a group';
    if (!values.clientId) e.clientId = 'Please select a client';
    const p = Number(values.principalLoan);
    if (values.principalLoan === '' || values.principalLoan == null || Number.isNaN(p)) e.principalLoan = 'Please enter principal loan';
    else if (!(p > 4999)) e.principalLoan = 'Principal loan should be 5,000 or greater';
    const s = Number(values.slotNo);
    if (!values.slotNo || !Number.isInteger(s) || s <= 0) e.slotNo = 'Please select a slot number';
    const c = Number(values.loanCycle);
    if (!values.loanCycle || !Number.isInteger(c) || c <= 0) e.loanCycle = 'Please enter a loan cycle number';
    if (!values.guarantorFirstName) e.guarantorFirstName = 'Please enter guarantor first name';
    if (!values.guarantorLastName) e.guarantorLastName = 'Please enter guarantor last name';
    if (!values.ciName) e.ciName = 'Please enter C.I. name';
    return e;
}

/**
 * @param {object} formValues the form's values (copied, not changed)
 * @param {object} ctx page state: currentUser, currentDate, transactionSettings, currentBranch,
 *   branchList, group (the selected group from groupList), selectedGroupId, clientId,
 *   clientType, fromCI, initialClientType, loanHistoryLoaded, selectedLoanId,
 *   selectedLoanStatus, groupLeader, slotNo, loanTerms, loWeeklyScheduleType,
 *   initialDateRelease, ciStatus, ciApprovedDate, ciReferenceCode, coMakerPending,
 *   coMakerPendingName, selectedCoMaker, comakerList, client (selectedClientObj || offsetClient),
 *   hasGuarantorPhoto, hasGuarantorId
 */
export function buildNewLoan(formValues, ctx) {
    const {
        currentUser, currentDate, transactionSettings, currentBranch, branchList, group, selectedGroupId,
        clientId, clientType, fromCI, initialClientType, loanHistoryLoaded, selectedLoanId, selectedLoanStatus,
        groupLeader, slotNo, loanTerms, loWeeklyScheduleType, initialDateRelease, ciStatus,
        ciApprovedDate: resolvedCiApprovedDate, ciReferenceCode: resolvedCiReferenceCode,
        coMakerPending, coMakerPendingName, selectedCoMaker, comakerList, client,
        hasGuarantorPhoto, hasGuarantorId,
    } = ctx;
    const values = { ...formValues };

    const ciMsg = ciBlockMessage({ clientType, fromCI, clientFlowVersion: currentBranch?.clientFlowVersion, ciStatus });
    if (ciMsg) return { error: ciMsg };

    // ── Guarantor ID photo is required ────────────────────────────────
    const requiresGuarantorDocs = currentBranch?.clientFlowVersion === 'v2';
    if (requiresGuarantorDocs && !hasGuarantorPhoto) return { error: 'Please upload a Guarantor Photo.' };
    if (requiresGuarantorDocs && !hasGuarantorId) return { error: 'Please upload a Guarantor Valid ID photo.' };

    values.currentDate   = currentDate;
    values.clientId      = clientId;
    values.dateOfRelease = values.dateOfRelease || initialDateRelease;
    values.loanFor       = values.dateOfRelease === currentDate ? 'today' : 'tomorrow';
    values.groupLeader   = groupLeader;
    values.groupId       = selectedGroupId;

    if (!group?.loanOfficerId || !group?.occurence) {
        return { error: 'Group details did not load. Please reload the page and try again.' };
    }

    values.group      = group;
    values.groupName  = group?.name;
    values.loId       = group?.loanOfficerId;
    values.occurence  = group?.occurence;

    // Group is authoritative (matches the server). One value drives terms,
    // payload and validation below.
    const scheduleType = group.occurence === 'weekly'
        ? resolveWeeklyScheduleType(group, loWeeklyScheduleType)
        : null;
    values.weeklyScheduleType = scheduleType;

    // ── v2 Date of Release validation ───────────────────────────────
    if (currentBranch?.clientFlowVersion === 'v2' && values.occurence) {
        if (ENFORCE_CI_DOR_VALIDATION) {
            if (!resolvedCiApprovedDate) {
                return { error: 'Cannot determine CI approval date. Please reload this page and try again.' };
            }
            const { valid, earliestDOR } = validateDateOfRelease(
                values.dateOfRelease, resolvedCiApprovedDate, values.occurence
            );
            if (!valid) {
                return { error: `Invalid Date of Release for ${values.occurence} loan. Earliest allowed date is ${earliestDOR}.` };
            }
        }
        values.ciApprovedDate = resolvedCiApprovedDate;
        values.ciReferenceCode = resolvedCiReferenceCode;
    }

    // group.branchId may be absent from list-by-group-occurence response.
    // Always fall back to currentUser.designatedBranchId for rep 3/4.
    const branch      = (Array.isArray(branchList) ? branchList : []).find(b => b._id === group?.branchId)
        || (currentBranch?._id === group?.branchId ? currentBranch : null);
    values.branchId   = branch?._id  || group?.branchId   || currentUser.designatedBranchId || null;
    values.branchName = branch?.name || group?.branchName || currentUser.designatedBranch   || '';

    // 'pending' in the LAF vocabulary = completed-loan member; the page's own 'pending' = prospect.
    const isExistingClientCI = fromCI && !!initialClientType
        && initialClientType !== 'prospect' && initialClientType !== 'balik';

    if (isExistingClientCI) {
        if (!loanHistoryLoaded) {
            return { error: 'Previous loan is still loading. Please wait a moment and try again.' };
        }
        if (selectedLoanId) {
            // advance = previous loan still active, active = completed.
            values.mode               = selectedLoanStatus === 'active' ? 'advance' : 'active';
            values.oldLoanId          = selectedLoanId;
            values.advanceTransaction = true;
        } else if (Number(values.loanCycle) > 1) {
            return { error: 'No previous active or completed loan found for this client, so a cycle ' +
                values.loanCycle + ' loan cannot be created. Please contact support.' };
        }
    } else if (clientType === 'advance' || clientType === 'active') {
        values.mode = clientType;
        values.oldLoanId = selectedLoanId;
        values.advanceTransaction = true;
    }

    values.slotNo      = slotNo;
    values.loanTerms   = loanTerms;
    values.insertedBy  = currentUser._id;
    values.modifiedBy  = currentUser._id;
    values.modifiedDate = moment(new Date()).format('YYYY-MM-DD');
    if (values.occurence === 'weekly') values.groupDay = group?.day;

    const loanCycle = values.loanCycle || 1;
    if (loanCycle === 1) {
        values.admissionCollection     = transactionSettings.admissionFee;
        values.lrfCollection           = values.principalLoan * transactionSettings.lrfRate;
        values.cbhbCollection          = transactionSettings.cbhbFee;
        values.addHospitalization      = transactionSettings.addHospitalization;
        values.otherPassbookCollection = transactionSettings.otherPassbookFee;
        values.otherPictureCollection  = transactionSettings.otherPictureFee;
    } else {
        values.admissionCollection     = 0;
        values.lrfCollection           = values.principalLoan * transactionSettings.lrfRate;
        values.cbhbCollection          = transactionSettings.cbhbFee;
        values.addHospitalization      = transactionSettings.addHospitalization;
        values.otherPassbookCollection = transactionSettings.otherPassbookFee;
        values.otherPictureCollection  = 0;
    }
    values.csfCollection = 0;
    values.csfWithdrawal = 0;
    values.csfReturnAmt  = 0;

    // ── Computed loan financials ────────────────────────────────────
    if (values.status !== 'active') {
        const serviceChargeRate = transactionSettings.serviceChargeRate;
        if (values.occurence === 'weekly') {
            const weeklyTermDays = scheduleType === 'accelerated' ? 12 : 24;
            values.activeLoan       = (values.principalLoan * serviceChargeRate) / weeklyTermDays;
            values.loanTerms        = weeklyTermDays;
        } else {
            values.loanTerms  = loanTerms;
            values.activeLoan = (values.principalLoan * serviceChargeRate) / (loanTerms === 60 ? 60 : 100);
        }
        values.loanBalance          = values.principalLoan * serviceChargeRate;
        values.amountRelease        = values.loanBalance;
        values.loanRelease          = values.loanBalance;
        values.currentReleaseAmount = values.amountRelease;
    }

    // ── Add mode only fields ───────────────────────────────────────────
    values.admissionDate      = currentDate;
    values.status             = 'pending';
    values.noOfPayments       = 0;
    values.lastUpdated        = null;
    values.mcbuWithdrawal     = 0;
    values.mcbuInterest       = 0;
    values.mcbuReturnAmt      = 0;
    values.coMakerPending     = coMakerPending;
    values.coMakerPendingName = coMakerPending ? (coMakerPendingName || null) : null;
    if (client) {
        values.fullName = `${client.lastName}, ${client.firstName}${client.middleName ? ' ' + client.middleName : ''}`.toUpperCase();
    }

    // ── CoMaker — store slot number AND client UUID ──────────────────
    if (selectedCoMaker) {
        const coMakerEntry = (comakerList || []).find(c => c.value === selectedCoMaker);
        values.coMaker   = coMakerEntry?.slotNo
            ? coMakerEntry.slotNo.toString()   // varchar — always string
            : null;
        values.coMakerId = coMakerEntry?.clientId || selectedCoMaker || null;
    } else {
        values.coMaker   = null;
        values.coMakerId = null;
    }
    if (!values.coMaker)   values.coMaker   = null;
    if (!values.coMakerId) values.coMakerId = null;
    if (values.coMakerId) {
        values.coMakerPending     = false;
        values.coMakerPendingName = null;
    }

    const loanLimit = values.occurence === 'daily'
        ? transactionSettings.loanDailyLimit
        : transactionSettings.loanWeeklyLimit;

    if (values.principalLoan > loanLimit) {
        return { error: `Invalid Principal Loan. Maximum is ${formatPricePhp(loanLimit)}.` };
    }
    if (loanCycle === 1 && groupLeader && values.mcbu < transactionSettings.mcbuCsfMCBUForNM) {
        return { error: `Invalid MCBU. Minimum for group leader is ${formatPricePhp(transactionSettings.mcbuCsfMCBUForNM)}.` };
    }
    if (values.principalLoan % 1000 !== 0) {
        return { error: 'Principal loan must be divisible by 1,000.' };
    }
    // Minimum MCBU applies to STANDARD weekly only. Accelerated has no minimum.
    if (values.occurence === 'weekly' && scheduleType === 'standard'
            && (!values.mcbu || parseFloat(values.mcbu) < transactionSettings.minWeeklyMcbuCollection)) {
        return { error: `Invalid MCBU. Please enter at least ${transactionSettings.minWeeklyMcbuCollection}.` };
    }
    if (loanTerms === 100 && values.principalLoan < 10000) {
        return { error: 'For 100-day loan term, principal must be ≥ 10,000.' };
    }

    return { values };
}

// handleCoMakerChange's check-comaker answer. @returns {{ block?: string, warn?: string } | null}
export function comakerWarning(res) {
    if (!res?.success) return null;
    if (res.selfCoMaker) return { block: 'A client cannot be their own co-maker.' };
    if (res.count > 0) {
        const names = (res.loans || []).map(l => `${l.fullName} (Slot ${l.slotNo})`).join(', ');
        return { warn: `Warning: This co-maker is already assigned to ${res.count} other loan(s) in this group: ${names}. Proceed only if intentional.` };
    }
    return null;
}

// After a new loan saves: the check-guarantor answer -> 'flag' (post clear-guarantor-flag
// with action 'flag') and the warning to show, or null.
export function guarantorFlagAction(checkRes, values) {
    if (checkRes?.success && checkRes.count > 0) {
        return {
            action: 'flag',
            message: `Loan saved but flagged for guarantor review. ` +
                `Guarantor "${values.guarantorFirstName} ${values.guarantorLastName}" ` +
                `appears on ${checkRes.count} other loan(s). Admin review required before LDF approval.`,
        };
    }
    return null;
}
