//src/lib/unclaimed-calculations.js
const toCents = (value) => {
    const amount = Number(value ?? 0);

    return Number.isFinite(amount)
        ? Math.round(amount * 100)
        : 0;
};

export function calculateOffsetAmounts(collection = {}) {
    const totalReturnCents = toCents(collection.mcbuReturnAmt);
    const csfCents = toCents(collection.csfReturnAmt);
    const paymentCollectionCents = toCents(collection.paymentCollection);
    const mcbuCents = totalReturnCents - csfCents;
    const unclaimedAmountCents =
        totalReturnCents - paymentCollectionCents;

    return {
        mcbu: mcbuCents / 100,
        csf: csfCents / 100,
        totalReturn: totalReturnCents / 100,
        paymentCollection: paymentCollectionCents / 100,
        unclaimedAmount: unclaimedAmountCents / 100,

        mcbuCents,
        csfCents,
        totalReturnCents,
        paymentCollectionCents,
        unclaimedAmountCents,
    };
}

export function calculateOffsetAmountsFromBalances({
    mcbu = 0,
    csf = 0,
    paymentCollection = 0,
} = {}) {
    const mcbuCents = toCents(mcbu);
    const csfCents = toCents(csf);

    return calculateOffsetAmounts({
        mcbuReturnAmt: (mcbuCents + csfCents) / 100,
        csfReturnAmt: csfCents / 100,
        paymentCollection,
    });
}

export function validateUnclaimedOffsetFromLoan(collection, loan) {
    if (!loan) {
        return {
            valid: false,
            code: 'OFFSET_LOAN_NOT_FOUND',
            message: 'Unable to verify the client loan. Please refresh the page.',
        };
    }

    const fields = [
        loan.mcbu ?? 0,
        loan.csf ?? 0,
        loan.loanBalance,
    ];

    if (
        fields.some(value =>
            value === null ||
            value === undefined ||
            value === '' ||
            !Number.isFinite(Number(value))
        )
    ) {
        return {
            valid: false,
            code: 'OFFSET_INVALID_DB_BALANCES',
            message: 'Unable to verify the actual loan and savings balances.',
        };
    }

    const amounts = calculateOffsetAmountsFromBalances({
        mcbu: loan.mcbu,
        csf: loan.csf,
        paymentCollection: loan.loanBalance,
    });

    // Actual database savings must not be negative.
    if (amounts.mcbuCents < 0 || amounts.csfCents < 0) {
        return {
            valid: false,
            code: 'OFFSET_NEGATIVE_SAVINGS',
            message: 'Cannot proceed with offset because MCBU or CSF savings are negative.',
            amounts,
        };
    }

    if (amounts.paymentCollectionCents < 0) {
        return {
            valid: false,
            code: 'OFFSET_INVALID_LOAN_BALANCE',
            message: 'Cannot proceed with offset because the loan balance is invalid.',
            amounts,
        };
    }

    // Unclaimed amount must be strictly positive.
    if (amounts.unclaimedAmountCents <= 0) {
        return {
            valid: false,
            code: 'OFFSET_UNCLAIMED_NO_SURPLUS',
            message: 'Offset - Unclaimed Amount requires a positive unclaimed balance.',
            amounts,
        };
    }

    // Compare the submitted transaction with the database calculation.
    const submitted = calculateOffsetAmounts(collection);

    if (
        submitted.totalReturnCents !== amounts.totalReturnCents ||
        submitted.csfCents !== amounts.csfCents ||
        submitted.paymentCollectionCents !== amounts.paymentCollectionCents
    ) {
        return {
            valid: false,
            code: 'OFFSET_BALANCE_MISMATCH',
            message: 'The submitted offset amounts do not match the actual loan balances. Please refresh the page and try again.',
            amounts,
        };
    }

    return {
        valid: true,
        amounts,
    };
}