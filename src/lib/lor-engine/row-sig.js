// Copied from the LOR pages (daily and weekly are identical). No imports.

// Snapshot of the user-editable fields. A row loaded from an already submitted collection whose snapshot is
// unchanged at Submit was not edited, so it is not re-sent (the server only needs what changed).
export const rowEditSig = (cc) => JSON.stringify([
    cc.paymentCollection, cc.mcbuCol, cc.csfCollection, cc.csfWithdrawal, cc.mcbuWithdrawal, cc.mcbuInterest,
    cc.mcbuReturnAmt, cc.csfReturnAmt, cc.excess, cc.status, cc.advance, cc.mispayment, cc.excused, cc.delinquent,
    typeof cc.remarks === 'string' ? cc.remarks : cc.remarks?.value ?? '', cc.closeRemarks ?? '',
    !!cc.mcbuWithdrawFlag, !!cc.offsetTransFlag, !!cc.mcbuInterestFlag,
]);

// True when the only edit since the row was loaded is the MCBU interest (a submitted row must not be re-sent for that).
export const onlyInterestChanged = (cc) => {
    try {
        const base = JSON.parse(cc._submittedSig || 'null');
        const cur = JSON.parse(rowEditSig(cc));
        if (!base) return false;
        base[5] = cur[5];
        base[base.length - 1] = cur[cur.length - 1];
        return JSON.stringify(base) === JSON.stringify(cur);
    } catch (e) {
        return false;
    }
};
