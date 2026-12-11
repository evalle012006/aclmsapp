// MCBU/CSF withdrawal from the group sheet, shared with the staff app. Verbatim from:
//  - lib/ui/action-dropdown.js ('MCBU Withdrawal' visibility)
//  - handleMcbuWithdrawal in the daily and weekly LOR pages (checks before the drawer opens)
//  - components/transactions/mcbu-withdrawal/AddUpdateMcbuWithdrawalDrawer.js, origin 'collection',
//    mode 'add' (limits, validation and the body POSTed to transactions/mcbu-withdrawal/save)
// The request is saved as 'pending' for the Branch Manager, then the sheet reloads.

/** Whether the row's action menu shows 'MCBU Withdrawal' (action-dropdown.js). */
export function showMcbuWithdrawalAction(data, { filter, currentDate, last5DaysOfTheMonth = [] }) {
    if (!data || data.hasMcbuWithdrawal || filter || data.draft) return false;
    const client = data.client;
    const isGLMonthEnd = client?.groupLeader && data.mcbu > 3000 && last5DaysOfTheMonth.includes(currentDate);
    if (data.occurence == 'weekly') {
        return !!((data.status == 'tomorrow' && Number(data.loanCycle) > 1) || isGLMonthEnd);
    }
    return !!(data.status == 'tomorrow' || isGLMonthEnd);
}

/** handleMcbuWithdrawal: returns the error the web shows, or null to open the form. */
export function checkStartMcbuWithdrawal(mode, selected, { transactionSettings, currentDate, last5DaysOfTheMonth }) {
    if (mode === 'weekly') {
        const isNewRelease = selected.status === 'tomorrow' && Number(selected.loanCycle) > 1;
        const isGLMonthEnd = !!selected.client?.groupLeader && parseFloat(selected.prevData?.mcbu ?? selected.mcbu) > 3000 && (last5DaysOfTheMonth || []).includes(currentDate);
        if (!(isNewRelease || isGLMonthEnd)) {
            return "MCBU Withdrawal is only allowed on a new release (loan cycle > 1) with status 'tomorrow', or for a group leader in the last 5 days of the month.";
        }
        const isGL = selected.client?.groupLeader || false;
        const minRetain = isGL
            ? (transactionSettings.minWeeklyMcbuWithdrawalGL ?? 3000)
            : (transactionSettings.minWeeklyMcbuWithdrawal  ?? 0);
        if (minRetain > 0 && parseFloat(selected.mcbu) <= minRetain) {
            return `MCBU Withdrawal not allowed. Client must have more than ₱${minRetain.toLocaleString()} MCBU balance.`;
        }
        if (parseFloat(selected.mcbu) > 0) return null;
        return 'Client has no MCBU collected.';
    }

    const isGL = selected.client?.groupLeader || false;
    const minRetain = isGL
        ? (transactionSettings.minDailyMcbuWithdrawalGL ?? 3000)
        : (transactionSettings.minDailyMcbuWithdrawal   ?? 1000);

    if (selected.loanCycle == 1 && !isGL) {
        return 'Error occured. MCBU Withdrawal is not allowed on first loan cycle.';
    } else if (selected.mcbuWithdrawal > 0) {
        return 'Error occured. MCBU Withdrawal has already been processed.';
    } else if (minRetain > 0 && parseFloat(selected.mcbu) <= minRetain) {
        return `MCBU Withdrawal not allowed. Client must have more than ₱${minRetain.toLocaleString()} MCBU balance.`;
    } else if (parseFloat(selected.mcbu) > 0) {
        return null;
    }
    return 'Client has no MCBU collected.';
}

/** The drawer's limits for this row. */
export function mcbuWithdrawalLimits(loan, { transactionSettings, currentDate, last5DaysOfTheMonth }) {
    const groupLeader = (loan?.client?.groupLeader) || (loan?.groupLeader) || false;
    const occurence = loan?.occurence || 'daily';
    const mcbu = loan?.mcbu || 0;
    const csf = loan?.csf || 0;

    const minRetain = groupLeader
        ? (occurence === 'weekly'
            ? (transactionSettings.minWeeklyMcbuWithdrawalGL ?? 3000)
            : (transactionSettings.minDailyMcbuWithdrawalGL  ?? 3000))
        : (occurence === 'weekly'
            ? (transactionSettings.minWeeklyMcbuWithdrawal  ?? 0)
            : (transactionSettings.minDailyMcbuWithdrawal   ?? 1000));

    // 0 = unlimited
    const maxMcbu = minRetain === 0 ? mcbu : Math.max(0, mcbu - minRetain);
    // group leaders can withdraw all CSF
    const maxCsf = groupLeader && csf > 0 ? csf : 0;

    const isTomorrowLoan = loan && (loan.occurence === 'daily' || loan.occurence === 'weekly') && loan.status === 'tomorrow';
    const isLast5Days = (last5DaysOfTheMonth || []).includes(currentDate);
    const allowedCsf = !!(groupLeader && (isTomorrowLoan || isLast5Days));

    return { isGroupLeader: !!groupLeader, minRetain, mcbu, csf, maxMcbu, maxCsf, allowedCsf };
}

const isInt = (n) => Number.isInteger(Number(n));

/** The drawer's validation (yup schema + handleSaveUpdate checks). Returns an error or null. */
export function validateMcbuWithdrawal({ mcbuAmount, csfAmount }, limits, formatPricePhp) {
    const m = Number(mcbuAmount || 0);
    const c = Number(csfAmount || 0);
    const { isGroupLeader, maxMcbu, maxCsf, csf, allowedCsf, minRetain } = limits;

    if (!isInt(m) || !isInt(c)) return 'Amounts must be whole pesos.';
    if (isGroupLeader && c > 0) {
        if (m < 0) return 'Amount should be 0 or greater';
    } else if (!(m > 0)) {
        return 'Amount should be greater than 0';
    }
    if (m > maxMcbu) return `Amount cannot exceed ${formatPricePhp(maxMcbu)}`;
    if (isGroupLeader && csf > 0 && allowedCsf) {
        if (c < 0) return 'Amount should be 0 or greater';
        if (c > maxCsf) return `CSF amount cannot exceed ${formatPricePhp(maxCsf)}`;
    } else if (c !== 0) {
        return 'CSF withdrawal is not allowed or no CSF balance';
    }
    if (m <= 0 && (!isGroupLeader || (isGroupLeader && c <= 0))) {
        return 'At least one withdrawal amount (MCBU or CSF) must be greater than 0';
    }
    if (m > maxMcbu) return `Cannot withdraw more than the excess over ₱${minRetain.toLocaleString()} MCBU balance`;
    return null;
}

/** The body the drawer POSTs to transactions/mcbu-withdrawal/save. */
export function buildMcbuWithdrawalRequest(loan, currentUser, currentDate, { mcbuAmount, csfAmount }) {
    return {
        loan_id: loan.loanId || '',
        branch_id: loan.branchId || currentUser?.designatedBranchId || '',
        lo_id: loan.loId || (currentUser?.role?.rep === 4 ? currentUser._id : ''),
        group_id: loan.groupId || '',
        client_id: loan.clientId || '',
        mcbu_withdrawal_amount: Number(mcbuAmount || 0),
        csf_withdrawal_amount: Number(csfAmount || 0),
        inserted_date: currentDate,
        inserted_by: currentUser._id,
        status: 'pending',
        division_id: currentUser.divisionId || '',
        region_id: currentUser.regionId || '',
        area_id: currentUser.areaId || '',
        group_leader: loan.client?.groupLeader || loan.groupLeader || false,
    };
}
