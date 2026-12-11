// AddLoanPage: "Initial date of release" and "Min/Max date" effects.
import moment from 'moment';
import { getEarliestDateOfRelease, getNextValidDate, ENFORCE_CI_DOR_VALIDATION } from '@/lib/date-utils';

/** @param {string[]} holidays 'MM-DD' strings (the web passes holidayList.map(h => h.date)) */
export function initialDateOfRelease(currentDate, holidays = []) {
    const dayName  = moment(currentDate).format('dddd');
    let addDays = 2;
    if (dayName === 'Friday')   addDays = 4;
    if (dayName === 'Saturday') addDays = 3;
    return getNextValidDate(moment(currentDate).add(addDays, 'days').format('YYYY-MM-DD'), holidays).format('YYYY-MM-DD');
}

/** @returns {{ minDate: Date, maxDate: Date }} */
export function dateOfReleaseRange({ currentDate, holidays = [], clientFlowVersion, ciApprovedDate, groupOccurence }) {
    const initialMin = moment(currentDate);
    let computedMinDate = initialMin.toDate();
    // v2: DOR can't fall inside the CI-approval-blocked window, even if
    // the holiday/weekend-based minimum would otherwise allow it.
    if (ENFORCE_CI_DOR_VALIDATION && clientFlowVersion === 'v2' && ciApprovedDate && groupOccurence) {
        try {
            const earliestDOR = getEarliestDateOfRelease(ciApprovedDate, groupOccurence);
            const earliestDORDate = moment(earliestDOR).toDate();
            if (earliestDORDate > computedMinDate) computedMinDate = earliestDORDate;
        } catch { /* unsupported occurence value mid-load — ignore, submit-time check still guards */ }
    }
    const nDays = groupOccurence === 'weekly'
        ? 14 // enough to reach into the following week regardless of current weekday
        : (initialMin.format('dddd') === 'Monday' ? 4 : 8);
    const maxDate = getNextValidDate(moment(initialMin).add(nDays, 'days').format('YYYY-MM-DD'), holidays).toDate();
    return { minDate: computedMinDate, maxDate };
}
