// The check when staff leave the MCBU or CSF field (handlePaymentValidation, onBlur) in the
// daily and weekly LOR pages, shared with the staff app. Verbatim apart from returning the
// message instead of toasting it. Daily uses getDailyMinMcbu, weekly getExpectedMcbu.
import { getMinMcbuHelpers } from './min-mcbu';

/**
 * @param {'daily'|'weekly'} mode
 * @param {object[]} data   rows shown (with totals), as on the page
 * @param {number} index    row index in data
 * @param {'mcbuCol'|'csfCol'} col
 * @param {string|number} rawValue  the field's value
 * @param {object} ctx      { csfEnabled, transactionSettings, last5DaysOfTheMonth, currentDate }
 * @param {object} deps     lmsLorDeps
 * @returns {{ data: object[], message: string|null }} data to store as the group's rows
 */
export function checkPaymentField(mode, data, index, col, rawValue, ctx, deps) {
    const { transactionSettings } = ctx;
    const { getDailyMinMcbu, getExpectedMcbu } = getMinMcbuHelpers(ctx, deps);
    const selected = data[index];
    let message = null;

    const value = rawValue ? parseFloat(rawValue) : 0;
    let temp = mode === 'daily' ? JSON.parse(JSON.stringify(selected)) : {...selected};
    switch (col) {
        case 'mcbuCol': {
            const noPaymentsToday = temp.paymentCollection / temp.activeLoan;
            const minMcbuCol = mode === 'daily'
                ? getDailyMinMcbu(noPaymentsToday, temp.remarks)
                : getExpectedMcbu(temp, noPaymentsToday, temp.remarks);
            if (!value || (value < minMcbuCol && Number.isInteger(minMcbuCol))) {
                message = `Error occured. Minimum MCBU collection is ${minMcbuCol}.`;
                temp.mcbuError = true;
            } else if (value > 5 && value % 5 !== 0) {
                // entry-time rule: MCBU collections above 5 are in multiples of 5
                message = `Error occured. MCBU collection must be divisible by 5 (entered ${value}; try ${Math.floor(value / 5) * 5} or ${Math.ceil(value / 5) * 5}).`;
                temp.mcbuError = true;
            } else {
                temp.mcbuError = false;
            }
            break;
        }
        case 'csfCol':
            if (!value || value < transactionSettings.minCsfCollection) {
                message = `Error occured. Minimum CSF collection is ${transactionSettings.minCsfCollection}.`;
                temp.csfError = true;
            } else if (value > 5 && value % 5 !== 0) {
                // entry-time rule: CSF collections above 5 are in multiples of 5
                message = `Error occured. CSF collection must be divisible by 5 (entered ${value}; try ${Math.floor(value / 5) * 5} or ${Math.ceil(value / 5) * 5}).`;
                temp.csfError = true;
            } else {
                temp.csfError = false;
            }
            break;
        default: break;
    }

    let tempList = [...data];
    tempList[index] = temp;

    tempList.sort((a, b) => { return a.slotNo - b.slotNo; });
    return { data: tempList, message };
}
