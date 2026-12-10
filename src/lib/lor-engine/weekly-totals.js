/**
 * src/lib/lor-engine/weekly-totals.js
 *
 * Totals row and empty-slot rows of the weekly LOR page (calculateTotals, computeRowTotal,
 * addBlankAndTotal). The totals row also feeds overallTotalNetCollection in the save payload.
 *
 * MECHANICAL EXTRACTION from src/pages/transactions/weekly-cash-collection/client/[uuid].js; the functions are unchanged.
 */

export function createWeeklyTotals(ctx, deps) {
    const { currentGroup, currentDate, dateFilter, filter, hasGroupLeader, csfEnabled, transactionSettings } = ctx;
    const { formatPricePhp, safeNumber } = deps;

    // ---- extracted functions (unchanged) ----
    const calculateTotals = (dataArr) => {
        let totalLoanRelease = 0;
        let totalLoanBalance = 0;
        let totalReleaseAmount = 0;
        let totalTargetLoanCollection = 0;
        let totalExcess = 0;
        let totalLoanCollection = 0;
        let totalFullPayment = 0;
        let totalMispayment = 0;
        let totalPastDue = 0;
        let totalMcbu = 0;
        let totalMcbuCol = 0;
        let totalMcbuWithdraw = 0;
        let totalMcbuReturn = 0;
        let totalMcbuInterest = 0;
        let totalCsf = 0;
        let totalCsfCollection = 0;
        let totalAdmissionFee = 0;
        let totalLrf = 0;
        let totalCbhb = 0;
        let totalAddHospitalization = 0;
        let totalOtherIncome = 0;
        let totalCsfWithdrawal = 0;
        let totalCollection = 0;
        let totalCsfReturnAmt = 0;
        let totalCsfIn = 0;

        dataArr.map(collection => {
            if (collection.status !== 'open' && collection.status !== 'totals') {
                if (collection.status === 'active' || collection?.transferred || (collection?.transfer && collection.status == 'tomorrow')) {
                    totalLoanRelease += collection.amountRelease ? collection.amountRelease !== '-' ? collection.amountRelease : 0 : 0;
                    totalLoanBalance += collection.loanBalance ? collection.loanBalance !== '-' ? collection.loanBalance : 0 : 0;
                }

                if (collection.status === 'tomorrow' || collection.tomorrow) {
                    totalReleaseAmount += collection.currentReleaseAmount ? collection.currentReleaseAmount !== '-' ? collection.currentReleaseAmount : 0 : 0;
                }

                if ((collection.status === 'tomorrow' || collection.tomorrow || collection?.transferred)) {
                    totalTargetLoanCollection += collection.history ? collection.history.activeLoan : 0;
                } else if (!collection.remarks || (collection.remarks && collection.remarks?.value !== 'delinquent' && !collection.remarks.value?.startsWith("excused-")) || collection?.transferred) {
                    totalTargetLoanCollection += collection.targetCollection  ? collection.targetCollection !== '-' ? collection.targetCollection : 0 : 0;
                }

                totalExcess += collection.excess ? collection.excess !== '-' ? collection.excess : 0 : 0;
                totalLoanCollection += collection.paymentCollection ? collection.paymentCollection !== '-' ? collection.paymentCollection : 0 : 0;
                totalFullPayment += collection.fullPayment ? collection.fullPayment !== '-' ? collection.fullPayment : 0 : 0;
                totalMispayment += collection.mispaymentStr === 'Yes' ? 1 : 0;
                totalPastDue += (collection.pastDue && collection.pastDue !== '-') ? collection.pastDue : 0;
                totalMcbu += collection.mcbu ? collection.mcbu : 0;
                totalMcbuCol += collection.mcbuCol ? collection.mcbuCol : 0;
                totalMcbuWithdraw += collection.mcbuWithdrawal ? collection.mcbuWithdrawal : 0;

                totalMcbuReturn += collection.mcbuReturnAmt ? collection.mcbuReturnAmt : 0;
                totalMcbuInterest += collection.mcbuInterest ? collection.mcbuInterest : 0;

                if (!['pending', 'rejected'].includes(collection.status)) {
                    totalCsf += safeNumber(collection.csf);
                    totalCsfIn += safeNumber(collection.csfIn);
                    totalCsfCollection += safeNumber(collection.csfCollection);
                    totalAdmissionFee += safeNumber(collection.admissionCollection);
                    totalLrf += safeNumber(collection.lrfCollection);
                    totalCbhb += safeNumber(collection.cbhbCollection);
                    totalAddHospitalization += safeNumber(collection.addHospitalization);
                    totalOtherIncome += safeNumber(collection.otherIncome);
                    totalCsfWithdrawal += safeNumber(collection.csfWithdrawal);
                    totalCollection += safeNumber(collection.totalCollection);
                    totalCsfReturnAmt += safeNumber(collection.csfReturnAmt);
                }
            }
        });

        const totals = {
            slotNo: 100,
            fullName: 'TOTALS',
            loanCycle: '',
            amountRelease: totalLoanRelease,
            amountReleaseStr: totalLoanRelease ? formatPricePhp(totalLoanRelease) : 0,
            mispaymentStr: totalMispayment,
            loanBalance: totalLoanBalance,
            loanBalanceStr: totalLoanBalance ? formatPricePhp(totalLoanBalance) : 0,
            currentReleaseAmount: totalReleaseAmount,
            currentReleaseAmountStr: totalReleaseAmount ? formatPricePhp(totalReleaseAmount) : 0,
            noOfPayments: '-',
            csf: totalCsf,
            csfStr: totalCsf > 0 ? formatPricePhp(totalCsf) : '-',
            mcbuStr: totalMcbu > 0 ? formatPricePhp(totalMcbu) : '-',
            mcbuColStr: totalMcbuCol > 0 ? formatPricePhp(totalMcbuCol) : '-',
            mcbuWithdrawalStr: totalMcbuWithdraw > 0 ? formatPricePhp(totalMcbuWithdraw) : '-',
            mcbuReturnAmtStr: totalMcbuReturn > 0 ? formatPricePhp(totalMcbuReturn) : '-',
            mcbuInterest: totalMcbuInterest,
            mcbuInterestStr: totalMcbuInterest > 0 ? formatPricePhp(totalMcbuInterest) : '-',
            csfIn: totalCsfIn,
            csfInStr: totalCsfIn > 0 ? formatPricePhp(totalCsfIn) : '-',
            csfCollection: totalCsfCollection,
            csfCollectionStr: totalCsfCollection > 0 ? formatPricePhp(totalCsfCollection) : '-',
            admissionCollection: totalAdmissionFee,
            lrfCollection: totalLrf,
            cbhbCollection: totalCbhb,
            addHospitalization: totalAddHospitalization,
            otherIncome: totalOtherIncome,
            csfWithdrawal: totalCsfWithdrawal,
            csfWithdrawalStr: totalCsfWithdrawal > 0 ? formatPricePhp(totalCsfWithdrawal) : '-',
            csfReturnAmt: totalCsfReturnAmt,
            csfReturnAmtStr: totalCsfReturnAmt > 0 ? formatPricePhp(totalCsfReturnAmt) : '-',
            totalCollection: totalCollection,
            targetCollection: totalTargetLoanCollection,
            targetCollectionStr: totalTargetLoanCollection ? formatPricePhp(totalTargetLoanCollection) : 0,
            excess: totalExcess,
            excessStr: totalExcess ? formatPricePhp(totalExcess) : 0,
            paymentCollection: totalLoanCollection,
            paymentCollectionStr: totalLoanCollection ? formatPricePhp(totalLoanCollection) : 0,
            remarks: '-',
            fullPayment: totalFullPayment,
            fullPaymentStr: totalFullPayment ? formatPricePhp(totalFullPayment) : 0,
            pastDue: totalPastDue,
            pastDueStr: formatPricePhp(totalPastDue),
            noMispaymentStr: '',
            clientStatus: '-',
            status: 'totals'
        };

        return totals;
    }

    const computeRowTotal = (cc) => (
        safeNumber(cc.mcbuCol) +
        safeNumber(cc.csfCollection) +
        safeNumber(cc.paymentCollection) +
        safeNumber(cc.admissionCollection) +
        safeNumber(cc.lrfCollection) +
        safeNumber(cc.cbhbCollection) +
        safeNumber(cc.addHospitalization) +
        safeNumber(cc.otherIncome) +
        safeNumber(cc.csfIn)
    ) - (
        safeNumber(cc.mcbuWithdrawal) +
        safeNumber(cc.csfWithdrawal) +
        safeNumber(cc.mcbuReturnAmt)
    );

    const addBlankAndTotal = (isFiltering, dataArr) => {
        let cashCollection = JSON.parse(JSON.stringify(dataArr));

        // totalCollection is only calculated once, at load. Typing a payment, MCBU or remark
        // never refreshed it, so edited rows (and the totals row summing them) stayed stale.
        cashCollection = cashCollection.map(cc => (
            cc.clientId && cc.status !== 'totals' && cc.status !== 'open'
                ? { ...cc, totalCollection: computeRowTotal(cc) }
                : cc
        ));

        const groupCapacity = currentGroup && currentGroup.capacity;
        const totalIdx = cashCollection.findIndex(cc => cc.status === 'totals');

        if (isFiltering) {
            for (let i = 1; i <= groupCapacity; i++) {
                const existData = cashCollection.find(cc => cc.slotNo === i && cc.status !== 'open');

                if (!existData) {
                    cashCollection.push({
                        slotNo: i,
                        fullName: '-',
                        loanCycle: '-',
                        amountReleaseStr: '-',
                        mispayment: false,
                        mispaymentStr: '-',
                        loanBalanceStr: '-',
                        mcbuStr: '-',
                        mcbuColStr: '-',
                        mcbuWithdrawalStr: '-',
                        mcbuReturnAmtStr: '-',
                        currentReleaseAmountStr: '-',
                        noOfPayments: '-',
                        targetCollectionStr: '-',
                        excessStr: '-',
                        paymentCollectionStr: '-',
                        remarks: '-',
                        fullPaymentStr: '-',
                        clientStatus: '-',
                        csfStr: '-',
                        csfCollectionStr: '-',
                        csfWithdrawalStr: '-',
                        csfReturnAmtStr: '-',
                        status: 'open',
                    });
                } else if (!existData.group) {
                    const index = cashCollection.indexOf(existData);
                    cashCollection[index] = {
                        ...existData,
                        group: currentGroup
                    }
                }
            }
            cashCollection.sort((a, b) => { return a.slotNo - b.slotNo; });

            if (totalIdx > -1) {
                cashCollection[totalIdx] = calculateTotals(cashCollection);
            } else {
                cashCollection.push(calculateTotals(cashCollection));
            }

            // setTimeout(() => {
            //     dispatch(setCashCollectionGroup(cashCollection));
            //     setLoading(false);
            // }, 500);
            return cashCollection;
        } else {
            for (let i = 1; i <= groupCapacity; i++) {
                const existData = cashCollection.find(cc => cc.slotNo === i);
                if (!existData) {
                    cashCollection.push({
                        slotNo: i,
                        fullName: '-',
                        loanCycle: '-',
                        amountReleaseStr: '-',
                        mispayment: false,
                        mispaymentStr: '-',
                        loanBalanceStr: '-',
                        currentReleaseAmountStr: '-',
                        noOfPayments: '-',
                        mcbuStr: '-',
                        mcbuColStr: '-',
                        mcbuWithdrawalStr: '-',
                        mcbuReturnAmtStr: '-',
                        targetCollectionStr: '-',
                        excessStr: '-',
                        paymentCollectionStr: '-',
                        remarks: '-',
                        fullPaymentStr: '-',
                        clientStatus: '-',
                        status: 'open'
                    });
                } else if (!existData.group) {
                    const index = cashCollection.indexOf(existData);
                    cashCollection[index] = {
                        ...existData,
                        group: currentGroup
                    }
                }
            }

            cashCollection.sort((a, b) => { return a.slotNo - b.slotNo; });

            if (totalIdx > -1) {
                cashCollection[totalIdx] = calculateTotals(cashCollection);
            } else {
                cashCollection.push(calculateTotals(cashCollection));
            }
            // setTimeout(() => {
            //     dispatch(setCashCollectionGroup(cashCollection));
            //     setLoading(false);
            // }, 500);
            return cashCollection;
        }
    }
    // ---- end of extracted functions ----

    return { calculateTotals, computeRowTotal, addBlankAndTotal };
}
