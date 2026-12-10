import { formatPricePhp, safeNumber } from '@/lib/utils';

const isOffsetRemark = (r) => String(typeof r === 'string' ? r : r?.value ?? '').startsWith('offset');
// Row status mirrors the cashCollections status: the new loan is 'active' in loans (future startDate)
// but its LOR row is 'tomorrow' (or still 'pending' if the cash collection was never flipped).
const NEW_LOAN_STATUSES = ['active', 'tomorrow', 'pending'];
const OLD_LOAN_STATUSES = ['closed', 'completed', 'pending'];

// Fields that live on the old (closed) loan's row after a reloan payoff but belong to the
// day's transaction; copied onto the new loan's row when that row has none. [amount, display]
const CARRY_FIELDS = [
    ['admissionCollection'], ['lrfCollection'], ['cbhbCollection'], ['addHospitalization'],
    ['otherPassbookCollection'], ['otherPictureCollection'], ['otherIncome'],
    ['mcbuInterest', 'mcbuInterestStr'], ['mcbuReturnAmt', 'mcbuReturnAmtStr'],
    ['mcbuWithdrawal', 'mcbuWithdrawalStr'], ['csfWithdrawal', 'csfWithdrawalStr'],
    ['csfReturnAmt', 'csfReturnAmtStr'], ['csfCollection', 'csfCollectionStr'],
    ['fullPayment', 'fullPaymentStr'],
];

/**
 * A reloaner whose new loan is already in the register must show ONE row (the new loan).
 * The previous loan (closed today by the reloan) is dropped, after its same-day figures
 * (fees, interest, MCBU/CSF return, full payment) are carried onto the new row so the
 * group totals do not change. Offset rows are never dropped: they hold the MCBU return.
 * Call before row totals are computed.
 */
export function mergeReloanRows(rows) {
    const byClient = new Map();
    rows.forEach((r, i) => {
        if (!r || !r.clientId || r.status === 'totals') return;
        if (!byClient.has(r.clientId)) byClient.set(r.clientId, []);
        byClient.get(r.clientId).push(i);
    });

    const drop = new Set();
    byClient.forEach((idxs) => {
        if (idxs.length < 2) return;
        const plain = idxs.filter(i => !rows[i].transfer && !rows[i].transferred);
        const newIdx = plain
            .filter(i => NEW_LOAN_STATUSES.includes(rows[i].status))
            .sort((a, b) => safeNumber(rows[b].loanCycle) - safeNumber(rows[a].loanCycle))[0];
        if (newIdx === undefined) return;
        const oldIdx = plain.find(i => i !== newIdx && OLD_LOAN_STATUSES.includes(rows[i].status)
            && safeNumber(rows[i].loanCycle) < safeNumber(rows[newIdx].loanCycle)
            && !isOffsetRemark(rows[i].remarks));
        if (oldIdx === undefined) return;

        const oldRow = rows[oldIdx];
        const newRow = { ...rows[newIdx] };
        CARRY_FIELDS.forEach(([amt, str]) => {
            if (!safeNumber(newRow[amt]) && safeNumber(oldRow[amt])) {
                newRow[amt] = oldRow[amt];
                if (str) newRow[str] = formatPricePhp(safeNumber(oldRow[amt]));
            }
        });
        if (!newRow.remarks || newRow.remarks === '-') newRow.remarks = oldRow.remarks;
        if (!newRow.history) newRow.history = oldRow.history;
        if (!newRow.fullPaymentDate) newRow.fullPaymentDate = oldRow.fullPaymentDate;
        if (!newRow._id) newRow._id = oldRow._id;
        rows[newIdx] = newRow;
        drop.add(oldIdx);
    });

    return drop.size ? rows.filter((_, i) => !drop.has(i)) : rows;
}
