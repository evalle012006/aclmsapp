// AddLoanPage: loan-history check (CI flow prefill), the CI gate in handleSaveUpdate,
// and the CI banner above the form.

/**
 * clients/loan-history answer -> what the page does with it.
 * @returns {{ error: string } | { selectedLoanId: string|null, selectedLoanStatus: string|null }}
 */
export function checkLoanHistory(loans) {
    loans = loans || [];
    // Block if a pending loan already exists for this client
    if (loans.some(l => l.status === 'pending')) {
        return { error: 'This client already has a pending loan application. Please check the Loan Applications list.' };
    }
    const latestLoan = loans
        .filter(l => l.status === 'active' || l.status === 'completed')
        .sort((a, b) => (Number(b.loanCycle) || 0) - (Number(a.loanCycle) || 0))[0];
    // A reloan with no payment yet cannot be paid off or advanced; edit or reject it instead.
    if (latestLoan?.prevLoanId && !(Number(latestLoan.noOfPayments) > 0)) {
        return {
            error: 'This client\'s current loan is a reloan that has no payment yet, so a new loan ' +
                'cannot be created. Edit or reject that loan instead.',
        };
    }
    return { selectedLoanId: latestLoan?._id || null, selectedLoanStatus: latestLoan?.status || null };
}

/** handleSaveUpdate's CI gate. @returns {string|null} the message that blocks saving */
export function ciBlockMessage({ clientType, fromCI, clientFlowVersion, ciStatus }) {
    const needsCICheck = clientType !== 'pending' && !fromCI && clientFlowVersion === 'v2';
    if (!needsCICheck) return null;
    if (!ciStatus) return 'Please wait — checking CI investigation status...';
    if (!ciStatus.hasCI) {
        return 'Cannot add loan: no approved CI investigation found for this client. ' +
            'A CI investigation must be completed before adding a loan.';
    }
    if (ciStatus.latestCI?.isOld) {
        return `Cannot add loan: CI investigation is outdated (${ciStatus.latestCI.monthsAgo} months ago). ` +
            'A new CI investigation must be completed before adding a loan.';
    }
    return null;
}

/** The CI banner: null when hidden. tone: 'checking' | 'danger' | 'warning' | 'success' */
export function ciBanner({ ciChecking, ciStatus, clientType, clientFlowVersion }) {
    if (!((ciChecking || ciStatus) && clientType !== 'pending' && clientFlowVersion === 'v2')) return null;
    if (ciChecking) return { tone: 'checking', title: 'Checking CI investigation status...', text: '' };
    if (ciStatus?.isBalik && !ciStatus?.hasCI) {
        return { tone: 'danger', title: 'CI Required — Balik Client',
            text: 'This client is returning after a loan offset. A new CI investigation is required before processing their reloan.' };
    }
    if (!ciStatus?.hasCI) {
        return { tone: 'danger', title: 'No CI Investigation Found',
            text: 'This client has no approved CI investigation on record. Please conduct a CI investigation before processing this reloan.' };
    }
    const by = ciStatus.latestCI.picUserName ? ` by ${ciStatus.latestCI.picUserName}` : '';
    if (ciStatus.latestCI?.isOld) {
        return { tone: 'warning', title: 'CI Investigation is Old',
            text: `Last CI was ${ciStatus.latestCI.monthsAgo} months ago${by}. Consider conducting a new CI investigation.` };
    }
    return { tone: 'success', title: 'CI Investigation Complete',
        text: `CI approved ${ciStatus.latestCI.monthsAgo === 0 ? 'this month' : `${ciStatus.latestCI.monthsAgo} month(s) ago`}${by}.` };
}
