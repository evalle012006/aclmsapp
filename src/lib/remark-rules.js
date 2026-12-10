// Per-remark collection rules for the Loan Officer Register (LOR), shared by the daily and weekly client pages.
// Pure functions: no React, no toast, no DB. The page shows the returned messages.
// Remark rules are being moved here one by one; Delinquent / Excused is the first.
import { formatPricePhp } from '@/lib/utils';

const toNum = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};

const finite = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(parseFloat(v)) ? parseFloat(v) : null);

const fmtOrDash = (n) => (n > 0 ? formatPricePhp(n) : '-');

/**
 * MCBU / CSF of the row as they were BEFORE today's collection, used when a remark wipes the collection.
 *
 * The row's mcbu / csf include today's mcbuCol / csfCollection. The old code subtracted the collection from the
 * current value, which is wrong whenever that value was not what the collection was added to (a Save Draft that is
 * re-opened and then transacted with another remark). prevData holds the start-of-transaction figures, so the result is
 * never allowed to stay above them: min(current - collection, prevData value).
 */
export const uncollectedMcbuCsf = (row) => {
    let mcbu = toNum(row.mcbu) - toNum(row.mcbuCol);
    const prevMcbu = finite(row.prevData?.mcbu);
    if (prevMcbu !== null && mcbu > prevMcbu) mcbu = prevMcbu;

    let csf = toNum(row.csf) - toNum(row.csfCollection);
    const prevCsf = finite(row.prevData?.csf);
    if (prevCsf !== null && csf > prevCsf) csf = prevCsf;

    return { mcbu, csf };
};

// takes today's MCBU / CSF collection back off the row (no-op when there is none)
const wipeMcbuCsfCollection = (t) => {
    if (toNum(t.mcbuCol) > 0 || toNum(t.csfCollection) > 0) {
        const { mcbu, csf } = uncollectedMcbuCsf(t);
        if (toNum(t.mcbuCol) > 0) {
            t.mcbu = mcbu;
            t.mcbuStr = t.mcbu > 0 ? formatPricePhp(t.mcbu) : '-';
        }
        if (toNum(t.csfCollection) > 0) {
            t.csf = csf;
            t.csfStr = t.csf > 0 ? formatPricePhp(t.csf) : '-';
        }
    }
    t.mcbuCol = 0;
    t.mcbuColStr = '-';
    t.csfCollection = 0;
    t.csfCollectionStr = '-';
};

/**
 * Delinquent / Excused remark (delinquent, delinquent-offset, delinquent-mcbu, excused-*).
 * Clears the collection (Actual, MCBU, CSF), restores balance and payment count; Delinquent for Offset keeps the payment;
 * Delinquent for MCBU keeps its own rule (MCBU is collected afterwards).
 *
 * @param {object} row the client row (not mutated)
 * @param {string} remarkValue
 * @param {{isDaily?:boolean, removeCsfIn?:(row:object)=>object}} opts removeCsfIn: the page's own CSF-in reset (depends on the group leader)
 * @returns {{row:object, errors:string[], warnings:string[]}}
 */
export const applyDelinquentRemark = (row, remarkValue, { isDaily = false, removeCsfIn = (r) => r } = {}) => {
    let t = JSON.parse(JSON.stringify(row));
    const errors = [];
    const warnings = [];
    const isDelinquent = remarkValue?.startsWith('delinquent');
    const isExcused = remarkValue?.startsWith('excused-');
    const mcbuTooHigh = 'Invalid remarks. MCBU is greater than the loan balance. Please contact admin for assistance.';

    t.error = false;
    t.mcbuError = false;

    // weekly: today's MCBU collection comes off first (daily takes it off with the rest of the collection below)
    if (!isDaily && toNum(t.mcbuCol) > 0) {
        t.mcbu = uncollectedMcbuCsf(t).mcbu;
        t.mcbuStr = t.mcbu > 0 ? formatPricePhp(t.mcbu) : '-';
        t.mcbuCol = 0;
        t.mcbuColStr = '-';
    } else if (!isDaily) {
        t.mcbuCol = 0;
        t.mcbuColStr = '-';
    }

    if (isDelinquent) {
        if (toNum(t.mcbu) >= toNum(t.loanBalance)) {
            errors.push(mcbuTooHigh);
            t.error = true;
        } else {
            t.delinquent = true;
        }
    }
    if (isExcused) t.excused = true;

    if (remarkValue === 'delinquent-offset') {
        if (toNum(t.paymentCollection) > 0 && toNum(t.paymentCollection) === toNum(t.activeLoan)) {
            t = removeCsfIn(t);
        } else {
            t.error = true;
            errors.push('Invalid remarks. Delinquent for Offset must be equal to the target collection.');
        }
    }

    if (remarkValue === 'delinquent-mcbu') {
        if (toNum(t.mcbu) >= toNum(t.loanBalance)) {
            errors.push(mcbuTooHigh);
            t.error = true;
        } else {
            t.dcmc = true;
            if (toNum(t.paymentCollection) > 0) {
                t.loanBalance = toNum(t.loanBalance) + toNum(t.paymentCollection);
                t.loanBalanceStr = formatPricePhp(t.loanBalance);
            }
            t.mispayment = true;
            t.mispaymentStr = 'Yes';
            t.activeLoan = 0;
            t.targetCollection = 0;
            t.targetCollectionStr = '-';
            if (toNum(t.mcbuCol) > 0) {
                t.mcbu = t.mcbu > 0 ? uncollectedMcbuCsf(t).mcbu : 0;
                t.mcbuStr = formatPricePhp(t.mcbu);
                t.mcbuCol = 0;
                t.mcbuColStr = '-';
                t.noOfPayments = t.noOfPayments - 1;
                t.noOfPaymentStr = t.noOfPayments + ' / ' + t.loanTerms;
            }
            t.paymentCollection = 0;
            t.paymentCollectionStr = '-';
            warnings.push("Please don't forget to add the collection in MCBU Collection field.");
            if (isDaily) t.allowMcbuCollection = true;
            t = removeCsfIn(t);
        }
        return { row: t, errors, warnings };
    }

    if (remarkValue === 'delinquent-offset') {
        t.mispayment = false;
        t.mispaymentStr = 'No';
    } else {
        // Delinquent and Excused both clear the Actual Collection (back to blank), restoring balance and payment count
        if (remarkValue === 'delinquent' || isExcused) {
            if (toNum(t.paymentCollection) > 0) {
                t.loanBalance = toNum(t.loanBalance) + toNum(t.paymentCollection);
                t.loanBalanceStr = formatPricePhp(t.loanBalance);
                t.noOfPayments = t.prevData?.noOfPayments;
                t.noOfPaymentStr = t.noOfPayments + '/' + t.loanTerms;
            }
            t.paymentCollection = 0;
            t.paymentCollectionStr = '-';
        }
        t.targetCollection = 0;
        t.activeLoan = 0;
        t.targetCollectionStr = '-';
        t.mispayment = true;
        t.mispaymentStr = 'Yes';
    }

    if (!t.error) {
        wipeMcbuCsfCollection(t);
        t = removeCsfIn(t);
    }

    return { row: t, errors, warnings };
};
