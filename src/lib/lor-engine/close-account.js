// Close/Offset dialog ("Close Account Remarks") of the LOR pages, shared with the staff app.
// Verbatim from handleSetCloseAccountRemarks / handleExitCloseAccountRemarks / handleOffsetUseMCBU
// in transactions/{daily,weekly}-cash-collection/client/[uuid].js (identical in both).
// The entry handler opens it: its effects carry showRemarksModal and closeLoan (the row).

/** Submit: the reason is required; locks MCBU/CSF entry on the closed row. */
export function confirmCloseAccount(data, closeLoan, closeAccountRemarks) {
    if (!String(closeAccountRemarks || '').trim()) {
        return { data: null, error: 'Offset requires a reason. Please enter the close account remarks.' };
    }

    const list = data.map(cc => {
        let temp = JSON.parse(JSON.stringify(cc));

        if (cc.loanId === closeLoan.loanId) {
            temp.closeRemarks = closeAccountRemarks;
            temp.disableMcbuCol = true;
            temp.disableCsfCol = true;
        }

        return temp;
    });

    return { data: list, error: null };
}

/** Cancel: clears the remark that opened the dialog. */
export function cancelCloseAccount(data, closeLoan) {
    return data.map(cc => {
        let temp = JSON.parse(JSON.stringify(cc));

        if (cc.loanId === closeLoan.loanId) {
            temp.remarks = "";
            temp.closeRemarks = "";
        }

        return temp;
    });
}

/** Whether the "Use MCBU as Payment" box is shown for this row. */
export const canOffsetUseMcbu = (closeLoan) =>
    !!(closeLoan && closeLoan.remarks && closeLoan.remarks.value !== 'offset-unclaimed' && closeLoan.remarks.value !== 'offset-matured-pd');

/**
 * Ticking "Use MCBU as Payment".
 * @returns {{ checked: boolean, remarks?: string, error?: string }} remarks is set when the box fills the reason in.
 */
export function offsetUseMcbu(data, checked) {
    if (checked && data) {
        if (data.mcbuReturnAmt < data.paymentCollection) {
            return { checked: false, error: 'Client has not enough MCBU collected.' };
        } else if (data.mcbuReturnAmt == 0 && data.mcbu < data.loanBalance) {
            return { checked: false, error: 'Client MCBU Return Amount is zero.' };
        } else if (data.loanBalance <= 0 && data.mcbuReturnAmt == 0) {
            return { checked: false, error: "Client don't have any loan balance to offset with MCBU." };
        } else if (data.loanBalance > 0) {
            return { checked: false, error: 'Client still has loan balance. Please add collection in Actual Collection field.' };
        } else {
            return { checked: true, remarks: "Used MCBU to offset loan balance" };
        }
    }
    return { checked };
}
