// MCBU minimum helpers, copied from the LOR pages (getDailyMinMcbu in the daily page;
// getWeeklyMinMcbu, getPartialPayoffMcbu, isPartialPayoff, getExpectedMcbu and
// isMcbuWithdrawalAllowed in the weekly page). No imports: helpers come from deps.
export function getMinMcbuHelpers(ctx, deps) {
    const { csfEnabled, transactionSettings, last5DaysOfTheMonth, currentDate } = ctx;
    const { resolveCsfMcbuAddOn, resolveWeeklyMcbuMinimum, LOR_NO_CSF_IN_REMARKS } = deps;

    const getDailyMinMcbu = (noPayments = 1, remarks = null) =>
        (transactionSettings.minDailyMcbuCollection * noPayments) + resolveCsfMcbuAddOn({
            csfEnabled,
            settings: transactionSettings,
            noPayments,
            exempt: !!(remarks?.value && LOR_NO_CSF_IN_REMARKS.includes(remarks.value)),
        });

    const getWeeklyMinMcbu = (weeklyScheduleType, noPayments = 1, remarks = null) =>
        (resolveWeeklyMcbuMinimum(transactionSettings, weeklyScheduleType) * noPayments) + resolveCsfMcbuAddOn({
            csfEnabled,
            settings: transactionSettings,
            noPayments,
            exempt: !!(remarks?.value && LOR_NO_CSF_IN_REMARKS.includes(remarks.value)),
        });
    const getPartialPayoffMcbu = (row, payment, remarks = null) => {
        const target = row?.activeLoan > 0 ? row.activeLoan : row?.history?.activeLoan;
        return getWeeklyMinMcbu(row?.group?.weeklyScheduleType, parseFloat(payment) / target, remarks);
    };
    const isPartialPayoff = (row) => {
        const target = row?.activeLoan > 0 ? row.activeLoan : row?.history?.activeLoan;
        const pay = parseFloat(row?.paymentCollection);
        return pay > 0 && target > 0 && pay < target && !(parseFloat(row?.loanBalance) > 0);
    };
    const getExpectedMcbu = (row, noPayments = 1, remarks = null) => isPartialPayoff(row)
        ? getPartialPayoffMcbu(row, row.paymentCollection, remarks)
        : getWeeklyMinMcbu(row?.group?.weeklyScheduleType, noPayments, remarks);
    const isMcbuWithdrawalAllowed = (cc) => {
        const isNewRelease = cc.status === 'tomorrow' && Number(cc.loanCycle) > 1;
        const isGLMonthEnd = !!cc.client?.groupLeader && parseFloat(cc.prevData?.mcbu ?? cc.mcbu) > 3000 && (last5DaysOfTheMonth || []).includes(currentDate);
        return isNewRelease || isGLMonthEnd;
    };

    return { getDailyMinMcbu, getWeeklyMinMcbu, getPartialPayoffMcbu, isPartialPayoff, getExpectedMcbu, isMcbuWithdrawalAllowed };
}
