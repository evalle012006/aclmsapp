/**
 * src/lib/lor-engine/weekly-entry.js
 *
 * What happens when a collection field is typed or a remark is picked on the weekly LOR
 * page: handlePaymentCollectionChange and the helpers it calls (setHistory, calculateCsfIn, removeCsfIn).
 *
 * MECHANICAL EXTRACTION from src/pages/transactions/weekly-cash-collection/client/[uuid].js; the functions are unchanged. Page-only side
 * effects are replaced by the shims below:
 *   dispatch(setCashCollectionGroup(list)) -> result.data
 *   toast.error / toast.warning             -> result.messages
 *   other React setters                     -> result.effects
 * Keep in sync with the page until its legacy inline code is removed.
 */

import { createWeeklyTotals } from './weekly-totals';
import { getMinMcbuHelpers } from './min-mcbu';

export function createWeeklyEntry(ctx, deps) {
    // ctx also feeds the totals and MCBU helpers: currentGroup, last5DaysOfTheMonth, dateFilter, filter
    const { currentDate, transactionSettings, csfEnabled, hasGroupLeader, prevDraft } = ctx;
    const D = deps;
    const {
        moment, formatPricePhp, safeNumber, LOR_NO_CSF_IN_REMARKS, applyDelinquentRemark, containsAnyLetters,
        maturedPdOffsetBalance, maturedPdOffsetMcbu, maturedPdNetPosition, isMaturedPdOffsetRow, resolveCsfMcbuAddOn, resolveWeeklyMcbuMinimum,
        resolveMispayment, restoreRemarkFlags, withClientName, isValidCoMaker, normalizeCoMaker, UppercaseFirstLetter,
    } = deps;
    const { calculateTotals } = createWeeklyTotals(ctx, deps);
    const helpers = getMinMcbuHelpers(ctx, deps);
    const { getDailyMinMcbu, getWeeklyMinMcbu, getPartialPayoffMcbu, isPartialPayoff, getExpectedMcbu, isMcbuWithdrawalAllowed } = helpers;

    let data = ctx.data;
    let result;
    const reset = () => { result = { data: null, messages: [], effects: {} }; };
    reset();
    const setCashCollectionGroup = (list) => list;
    const dispatch = (list) => { result.data = list; data = list; };
    const toast = {
        error: (m) => result.messages.push({ level: 'error', text: m }),
        warning: (m) => result.messages.push({ level: 'warning', text: m }),
        info: (m) => result.messages.push({ level: 'info', text: m }),
        success: (m) => result.messages.push({ level: 'success', text: m }),
    };
    const effect = (k) => (v) => { result.effects[k] = v; };
    const setEditMode = effect('editMode');
    const setCloseLoan = effect('closeLoan');
    const setShowRemarksModal = effect('showRemarksModal');
    const setOffsetUseMCBU = effect('offsetUseMCBU');
    const setCloseAccountRemarks = effect('closeAccountRemarks');
    const setChangeRemarks = effect('changeRemarks');
    const setShowMcbuWithdrawalDrawer = effect('showMcbuWithdrawalDrawer');
    const setLoan = effect('loan');

    // ---- extracted functions (unchanged) ----
    const handlePaymentCollectionChange = (e, index, type) => {
        const totalObj = data.find(o => o.status === 'totals');
        const totalIdx = data.indexOf(totalObj);

        if (type === 'amount') {
            // Offset - Matured PD: payment is auto-computed (loan balance - MCBU), no manual input
            if (data[index]?.remarks?.value === 'offset-matured-pd' || (data[index]?.maturedPDPrevTransaction && data[index]?.remarks?.value?.startsWith('offset'))) return;
            const value = e.target.value;
            let payment = value ? value : 0;

            let list = data.map((cc, idx) => {
                let temp = {...cc};
                if (temp.status !== 'open') {
                    if (idx === index) {
                        temp.error = false;
                        temp.dcmc = false;
                        temp.mpdc = false;
                        if (temp.prevData) {
                            temp.loanBalance = temp.prevData.loanBalance;
                            temp.loanBalanceStr = formatPricePhp(temp.loanBalance);
                            temp.total = temp.prevData.total;
                            temp.noOfPayments = temp.prevData.noOfPayments;
                            temp.noOfPaymentStr = temp.noOfPayments + " / " + temp.loanTerms;
                            temp.amountRelease = temp.prevData.amountRelease;
                            temp.amountReleaseStr = formatPricePhp(temp.prevData.amountRelease);
                            temp.excess = temp.prevData.excess;
                            temp.excessStr = (temp.excess > 0 || temp.excess !== '-') ? formatPricePhp(temp.excess) : '-';
                            temp.fullPayment = 0;
                            temp.fullPaymentStr = '-';
                            temp.activeLoan = temp.prevData.activeLoan;
                            temp.targetCollection = temp.activeLoan;
                            temp.targetCollectionStr = formatPricePhp(temp.activeLoan);
                            temp.remarks = '';
                            temp.pastDue = temp.prevData.pastDue;
                            temp.pastDueStr = temp.pastDue > 0 ? formatPricePhp(temp.pastDue) : '-';
                            temp.status = 'active';
                            temp.advanceDays = temp.prevData.advanceDays;
                            // temp.mcbu = temp.prevData.mcbu;
                            // temp.mcbuStr = temp.mcbu > 0 ? formatPricePhp(temp.mcbu) : '-';
                            // temp.mcbuCol = 0;
                            // temp.mcbuColStr = '-';
                            if (!temp.hasMcbuWithdrawal) {
                                temp.mcbuWithdrawal = 0;
                                temp.mcbuWithdrawalStr = '-';
                            }
                            
                            temp.mcbuReturnAmt = 0;
                            temp.mcbuReturnAmtStr = '-';
                            delete temp.excused;
                            delete temp.delinquent;
                        } else {
                            temp.prevData = {
                                amountRelease: temp.amountRelease,
                                paymentCollection: temp.paymentCollection,
                                excess: temp.excess !== '-' ? temp.excess : 0,
                                loanBalance: temp.loanBalance,
                                activeLoan: temp.activeLoan,
                                noOfPayments: temp.noOfPayments,
                                total: temp.total,
                                pastDue: temp.pastDue,
                                mcbu: temp.mcbu,
                                csf: temp.csf,
                                advanceDays: temp.advanceDays
                            };
                        }

                        if (value && parseInt(value) != 0) {
                            if (containsAnyLetters(value)) {
                                toast.error("Invalid amount in actual collection. Please input numeric only.");
                                temp.error = true;
                                temp.paymentCollection = 0;
                            } else if (parseFloat(payment) > temp.loanBalance) {
                                toast.error("Actual collection is greater than the loan balance.");
                                temp.error = true;
                                temp.paymentCollection = 0;
                            } else if (parseFloat(payment) === 0 || parseFloat(payment) === temp.activeLoan 
                                || (parseFloat(payment) > temp.activeLoan && parseFloat(payment) % parseFloat(temp.activeLoan) === 0)
                                || parseFloat(payment) === parseFloat(temp.loanBalance)
                                || (parseFloat(payment) > 0 && parseFloat(payment) < parseFloat(temp.activeLoan))) {
                                temp.dirty = true;
                                temp.error = false;
    
                                temp.paymentCollection = parseFloat(payment);
                                temp.paymentCollectionStr = formatPricePhp(payment);
                                const prevLoanBalance = temp.loanBalance;
                                temp.loanBalance = parseFloat(temp.loanBalance) - parseFloat(payment);
                                temp.loanBalanceStr = temp.loanBalance > 0 ? formatPricePhp(temp.loanBalance) : 0;
                                temp.total = parseFloat(temp.total) + parseFloat(payment);
                                temp.totalStr = formatPricePhp(temp.total);
        
                                temp.excess =  0;
                                temp.excessStr = '-';
                                if (parseFloat(payment) == 0) {
                                    temp.noOfPayments = temp.noOfPayments <= 0 ? 0 : temp.noOfPayments - 1;
                                    temp.mispayment = true;
                                    temp.mispaymentStr = 'Yes';
                                } else if (parseFloat(payment) > parseFloat(temp.activeLoan)) {
                                    temp.mcbu = safeNumber(temp.prevData.mcbu);
                                    temp.mcbuStr = formatPricePhp(temp.mcbu);
                                    temp.excess = parseFloat(payment) - parseFloat(temp.activeLoan);
                                    temp.excessStr = formatPricePhp(temp.excess);
                                    temp.mispayment = false;
                                    temp.mispaymentStr = "No";
    
                                    const noPayments = parseInt(payment) / parseInt(temp.activeLoan);
                                    temp.noOfPayments = Math.ceil(temp.noOfPayments + noPayments); // payoff can be a fraction of a payment: count is a whole number, rounded up
                                    const finalMcbu = getWeeklyMinMcbu(temp.group?.weeklyScheduleType, noPayments);
                                    temp.mcbuCol = finalMcbu;
                                    temp.mcbuColStr = formatPricePhp(temp.mcbuCol);
                                    temp.mcbu = temp.mcbu ? parseFloat(temp.mcbu) + temp.mcbuCol : 0 + temp.mcbuCol;
                                    temp.mcbuStr = formatPricePhp(temp.mcbu);
                                    temp.mcbuError = false;
                                } else if (parseFloat(payment) < parseFloat(temp.activeLoan)) {
                                    temp.excess =  0;
                                    if (parseFloat(payment) === parseFloat(prevLoanBalance)) {
                                        // final payoff smaller than one installment: a payment, not a mispay
                                        temp.mcbu = safeNumber(temp.prevData.mcbu);
                                        temp.mcbuCol = getPartialPayoffMcbu(temp, payment);
                                        temp.mcbuColStr = formatPricePhp(temp.mcbuCol);
                                        temp.mcbu = temp.mcbu + temp.mcbuCol;
                                        temp.mcbuStr = formatPricePhp(temp.mcbu);
                                        temp.mcbuError = false;
                                        temp.mispayment = false;
                                        temp.mispaymentStr = 'No';
                                        temp.noOfPayments = temp.noOfPayments + 1;
                                    } else {
                                        temp.mispayment = true;
                                        temp.mispaymentStr = 'Yes';
                                        temp.error = true;
                                    }
                                } else {
                                    temp.mcbu = safeNumber(temp.prevData.mcbu);
                                    temp.mcbuStr = formatPricePhp(temp.mcbu);
                                    temp.mcbuCol = getWeeklyMinMcbu(temp.group?.weeklyScheduleType, 1);
                                    temp.mcbuColStr = formatPricePhp(temp.mcbuCol);
                                    temp.mcbu = temp.mcbu ? parseFloat(temp.mcbu) + temp.mcbuCol : 0 + temp.mcbuCol;
                                    temp.mcbuStr = formatPricePhp(temp.mcbu);
                                    temp.mcbuError = false;
                                    temp.mispayment = false;
                                    temp.mispaymentStr = 'No';
                                    temp.noOfPayments = temp.noOfPayments + 1;
                                }
        
                                temp.noOfPaymentStr = temp.noOfPayments + ' / ' + temp.loanTerms;
    
                                temp = setHistory(temp, prevLoanBalance);
        
                                if (temp.loanBalance <= 0) {
                                    temp.fullPayment = temp.amountRelease;
                                    temp.fullPaymentStr = formatPricePhp(temp.fullPayment);
                                    temp.loanBalanceStr = 0;
                                    temp.amountRelease = 0;
                                    temp.amountReleaseStr = 0;
                                }

                                const noPaymentsToday = value / temp.activeLoan;
                                const minMcbuCol = getExpectedMcbu(temp, noPaymentsToday);
                                if (!temp.mcbuCol || temp.mcbuCol < minMcbuCol) {
                                    temp.mcbuError = true;
                                }
                            } 
                            // else if (parseFloat(payment) > 0 && parseFloat(payment) < targetCollection) {
                            //     // toast.error("Actual collection is below the target collection.");
                            //     temp.error = true;
                            //     temp.paymentCollection = parseFloat(payment);
                            // } 
                            else if (parseFloat(payment) % parseFloat(temp.activeLoan) !== 0) {
                                // toast.error("Actual collection should be divisible by 100.");
                                temp.paymentCollection = parseFloat(payment);
                                temp.error = true;
                                if (temp.remarks && (temp.remarks.value === "past due" || temp.remarks.value?.startsWith('excused-') || temp.remarks.value?.startsWith('delinquent') || temp.remarks.value?.startsWith('collection-')) ) {
                                    temp.paymentCollection = parseFloat(payment);
                                    temp.paymentCollectionStr = formatPricePhp(temp.paymentCollection);
                                    temp.error = false;
                                }
                            }
                        } else {
                            temp.paymentCollection = 0;
                            temp.mcbuCol = 0;
                            temp.mcbuColStr = '-';
                            temp.mispayment = false;
                            temp.mispaymentStr = 'No';
                            temp.remarks = "";
                        }
                    } 

                    temp._dirty = true;
                } 
                return temp;
            });

            const totalsObj = calculateTotals(list);
            list[totalIdx] = totalsObj;

            list.sort((a, b) => { return a.slotNo - b.slotNo; });
            dispatch(setCashCollectionGroup(list));
        } else if (type === 'mcbuCol') {
            const value = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
                    
            const mcbuCol = value;
            let list = data.map((cc, idx) => {
                let temp = JSON.parse(JSON.stringify(cc));
        
                if (idx === index) {
                    if (temp.prevData == null) {
                        temp.prevData = {
                            amountRelease: temp.amountRelease,
                            paymentCollection: temp.paymentCollection,
                            excess: temp.excess !== '-' ? temp.excess : 0,
                            loanBalance: temp.loanBalance,
                            activeLoan: temp.activeLoan,
                            noOfPayments: temp.noOfPayments,
                            total: temp.total,
                            pastDue: temp.pastDue,
                            mcbu: temp.mcbu,
                            advanceDays: temp.advanceDays,
                            mcbuCol: temp.mcbuCol,
                            csf: temp.csf,
                            csfCollection: temp.csfCollection
                        };
                    }

                    temp.mcbu = temp.prevData.mcbu;
        
                    if (mcbuCol >= 0) {
                        if (temp.dcmc || temp.mpdc) {
                            if (temp?.prevData?.activeLoan > 0 && temp?.prevData?.activeLoan == mcbuCol) {
                                toast.error('Error occured. MCBU Collection should not be equal to the target collection. You can use the normal transaction');
                                temp.mcbuError = true;
                                temp.mcbuCol = mcbuCol;
                                temp.mcbuColStr = '-';
                            } else {
                                temp.mcbuCol = mcbuCol;
                                temp.mcbuColStr = formatPricePhp(mcbuCol);
                                temp.mcbu += mcbuCol;
                                temp.mcbuStr = formatPricePhp(temp.mcbu);
                                temp.prevData = {
                                    ...temp.prevData,
                                    mcbuCol: mcbuCol,
                                    csfCollection: 0
                                };
                            }
                        } else {
                            const noPaymentsToday = temp.paymentCollection / temp.activeLoan;
                            const minMcbuCol = getExpectedMcbu(temp, noPaymentsToday, temp.remarks);
                            if (mcbuCol > 0 && mcbuCol < minMcbuCol) {
                                temp.mcbuError = true;
                                temp.mcbuCol = mcbuCol;
                                temp.mcbuColStr = formatPricePhp(mcbuCol);
                            } else {
                                temp.mcbuError = false;
                                temp.mcbuCol = mcbuCol;
                                temp.mcbuColStr = formatPricePhp(mcbuCol);
                                temp.mcbu += mcbuCol;
                                temp.mcbuStr = formatPricePhp(temp.mcbu);
                                temp.prevData = {
                                    ...temp.prevData,
                                    mcbuCol: mcbuCol
                                };
                            }
                        }

                        temp._dirty = true;
                    } else {
                        temp.mcbuCol = 0;
                        temp.mcbuColStr = '-';
                    }
                }
        
                return temp;
            });
        
            const totalsObj = calculateTotals(list);
            list[totalIdx] = totalsObj;
        
            list.sort((a, b) => { return a.slotNo - b.slotNo; });
            dispatch(setCashCollectionGroup(list));
        } else if (type === 'csfCol') {
            const value = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
            
            const csfCol = value;
            let list = data.map((cc, idx) => {
                let temp = JSON.parse(JSON.stringify(cc));
        
                if (idx === index) {
                    if (temp.prevData == null) {
                        temp.prevData = {
                            amountRelease: temp.amountRelease,
                            paymentCollection: temp.paymentCollection,
                            excess: temp.excess !== '-' ? temp.excess : 0,
                            loanBalance: temp.loanBalance,
                            activeLoan: temp.activeLoan,
                            noOfPayments: temp.noOfPayments,
                            total: temp.total,
                            pastDue: temp.pastDue,
                            mcbu: temp.mcbu,
                            csf: temp.csf,
                            advanceDays: temp.advanceDays,
                            csfCollection: temp.csfCollection,
                            mcbuCol: temp.mcbuCol
                        };
                    }

                    temp.csf = safeNumber(temp.prevData.csf);
        
                    if (csfCol >= 0) {
                        if (csfCol > 0 && csfCol < transactionSettings.minCsfCollection) {
                            temp.csfError = true;
                            temp.csfCollection = csfCol;
                        } else {
                            temp.csfError = false;
                            temp.csfCollection = csfCol;
                            temp.csfCollectionStr = csfCol > 0 ? formatPricePhp(csfCol) : '-';
                            temp.csf += csfCol;
                            temp.csfStr = temp.csf > 0 ? formatPricePhp(temp.csf) : '-';
                            temp.prevData = {
                                ...temp.prevData,
                                csfCollection: csfCol
                            };
                        }
                        temp._dirty = true;
                    } else {
                        temp.csfCollection = 0;
                    }
                }
        
                return temp;
            });
        
            const totalsObj = calculateTotals(list);
            list[totalIdx] = totalsObj;
        
            list.sort((a, b) => { return a.slotNo - b.slotNo; });
            dispatch(setCashCollectionGroup(list));
        } else if (type === 'mcbuWithdrawal') {
            const value = e.target.value ? parseFloat(e.target.value) : 0;
            
            const mcbuWithdrawal = value;

            let list = data.map((cc, idx) => {
                let temp = JSON.parse(JSON.stringify(cc));

                if (idx === index) {
                    if (temp?.prevData != null) {
                        temp.mcbu = temp.prevData.mcbu;
                        temp.mcbuStr = formatPricePhp(temp.mcbu);
                    } else {
                        temp.prevData = {
                            amountRelease: temp.amountRelease,
                            paymentCollection: temp.paymentCollection,
                            excess: temp.excess !== '-' ? temp.excess : 0,
                            loanBalance: temp.loanBalance,
                            activeLoan: temp.activeLoan,
                            noOfPayments: temp.noOfPayments,
                            total: temp.total,
                            pastDue: temp.pastDue,
                            mcbu: temp.mcbu
                        };
                    }

                    if (mcbuWithdrawal < 50) {
                        temp.mcbuError = true;
                    } else if (mcbuWithdrawal > temp.mcbu) {
                        temp.mcbuError = true;
                    } else {
                        temp.mcbuError = false;
                        temp.mcbuWithdrawal = mcbuWithdrawal;
                        temp.mcbuWithdrawalStr = formatPricePhp(mcbuWithdrawal);
                        temp.mcbu += temp.mcbuCol;
                        if (temp.mcbu > 0) {
                            temp.mcbu = parseFloat(temp.mcbu) - mcbuWithdrawal;
                            temp.mcbuStr = formatPricePhp(temp.mcbu);   
                        }
                        
                        temp._dirty = true;
                    }
                }

                return temp;
            });

            const totalsObj = calculateTotals(list);
            list[totalIdx] = totalsObj;

            list.sort((a, b) => { return a.slotNo - b.slotNo; });
            dispatch(setCashCollectionGroup(list));
        } else if (type === 'mcbuInterest') {
            const value = e.target.value ? parseFloat(e.target.value) : 0;
            if (value > 0) {
                const mcbuInterest = value;
                let list = data.map((cc, idx) => {
                    let temp = JSON.parse(JSON.stringify(cc));

                    if (idx === index) {
                        if (temp.prevData != null) {
                            temp.mcbu = temp.prevData.mcbu;
                            temp.mcbuStr = formatPricePhp(temp.mcbu);
                        } else {
                            temp.prevData = {
                                amountRelease: temp.amountRelease,
                                paymentCollection: temp.paymentCollection,
                                excess: temp.excess !== '-' ? temp.excess : 0,
                                loanBalance: temp.loanBalance,
                                activeLoan: temp.activeLoan,
                                noOfPayments: temp.noOfPayments,
                                total: temp.total,
                                pastDue: temp.pastDue,
                                mcbu: temp.mcbu
                            };
                        }

                        if (temp.mcbuCol > 0) {
                            temp.mcbu += temp.mcbuCol;
                        }

                        temp.mcbuInterest = mcbuInterest;
                        temp.mcbuInterestStr = formatPricePhp(mcbuInterest);
                        temp.mcbu = temp.mcbu + mcbuInterest;
                        temp.mcbuStr = formatPricePhp(temp.mcbu);
                        
                        temp._dirty = true;
                    }

                    return temp;
                });

                const totalsObj = calculateTotals(list);
                list[totalIdx] = totalsObj;

                list.sort((a, b) => { return a.slotNo - b.slotNo; });
                dispatch(setCashCollectionGroup(list));
            }
        } else if (type === 'remarks') {
            const remarks = e;
            let list = data.map((cc, idx) => {
                let temp = JSON.parse(JSON.stringify(cc));
                const wasMaturedPD = !!(temp.maturedPD || temp.maturedPDPrevTransaction);
                const prevMaturedPastDue = temp.maturedPastDue;
                
                if (idx === index) {
                    if (temp.status === 'completed' && prevDraft) {
                        toast.error('Changing of completed remarks while there are previous draft transactions is not allowed.');
                    // } else if (temp.advanceDays > 0 && (!temp.remarks || temp.remarks == '-') && remarks.value != 'excused advance payment' && temp.loanBalance > 0) {
                    //     toast.error('Error occured. Please set remarks as Excused Advance Payment.');
                    } else {
                        if (temp.status === 'completed' && (remarks?.value && remarks?.value.startsWith('collection-') || (remarks.value?.startsWith('offset') || remarks.value?.startsWith('reloaner')))) {
                            setEditMode(true);
                            setChangeRemarks(true);
                        }

                        let mcbuErrorData = false;
                        
                        if ((temp.status == 'active' || (temp.status == 'completed' && temp.paymentCollection > 0)) && (remarks.value && ['reloaner', 'double payment', 'advance payment'].includes(remarks.value))) {
                            const activeLoan = temp.activeLoan > 0 ? temp.activeLoan : temp.history?.activeLoan;
                            const noPaymentsToday = temp.paymentCollection / activeLoan;
                            const expectedMcbu = getExpectedMcbu(temp, noPaymentsToday, remarks);
                            
                            if (!temp.mcbuCol) {
                                temp.mcbuError = true;
                                toast.error(`Error occured. No MCBU Collection detected.`);
                                mcbuErrorData = true;
                            } else if (temp.mcbuCol < expectedMcbu) {
                                temp.mcbuError = true;
                                toast.error(`Error occured. MCBU Collection is below the expected amount of ${expectedMcbu}.`);
                                mcbuErrorData = true;
                            } else {
                                temp.mcbuError = false;
                                mcbuErrorData = false;
                            }
                        }
    
                        if (temp.status === "completed" && (remarks.value && !(remarks.value?.startsWith('offset') || remarks.value?.startsWith('reloaner')))) {
                            toast.error("Error occured. Invalid remarks. Should only choose a reloaner/offset remarks.");
                        } else if (temp.status === "completed" && (temp.hasMcbuWithdrawal || temp.hasCsfWithdrawal) && (remarks?.value && !remarks.value?.startsWith('reloaner'))) {
                            toast.error(`Error occured. Invalid remarks. Slot No ${temp.slotNo} has ${temp.hasMcbuWithdrawal ? 'MCBU' : 'CSF'} withdrawal transaction. Should only choose a reloaner remarks.`);
                        } else if (!wasMaturedPD && remarks.value == 'offset-matured-pd' ) {
                            temp.error = true;
                            toast.error("Invalid remarks. Client was not mark as matured past due.");
                        } else if (wasMaturedPD && remarks.value == 'offset-matured-pd' && maturedPdOffsetMcbu(temp) > maturedPdOffsetBalance(temp)) {
                            temp.error = true;
                            toast.error("Invalid remarks. MCBU is greater than the loan balance. Please use the regular Offset remarks.");
                        } else if (temp.loanBalance > 0 && (temp.remarks && temp.remarks?.value != "matured-past due") && (remarks.value && (remarks.value?.startsWith('offset') || remarks.value?.startsWith('reloaner'))) && temp.mcbu < temp.loanBalance) {
                            toast.error("Error occured. Invalid remarks. Should only choose a reloaner/offset remarks.");
                        } else if (temp.hasMcbuWithdrawal &&(remarks.value && remarks.value?.startsWith('offset'))) {
                            toast.error("Error occured. Invalid remarks. Slot No " + temp.slotNo + " has MCBU withdrawal transaction. Should only choose a reloaner remarks.");
                        } else if (!mcbuErrorData) {
                            // always reset these fields
                            temp.error = false;
                            temp.dcmc = false;
                            temp.mpdc = false;
                            if (temp.prevData != null) {
                                temp.targetCollection = temp.prevData.activeLoan;
                                temp.activeLoan = temp.prevData.activeLoan;
                                temp.pastDue = temp.prevData.pastDue;
                                temp.pastDueStr = temp.pastDue > 0 ? formatPricePhp(temp.pastDue) : '-';
                                temp.advanceDays = temp.prevData.advanceDays;
                            } else {
                                temp.prevData = {
                                    amountRelease: temp.amountRelease,
                                    paymentCollection: temp.paymentCollection,
                                    excess: temp.excess && temp.excess !== '-' ? temp.excess : 0,
                                    loanBalance: temp.loanBalance,
                                    activeLoan: temp.activeLoan,
                                    noOfPayments: temp.noOfPayments,
                                    total: temp.total,
                                    pastDue: temp.pastDue,
                                    mcbu: temp.mcbu,
                                    advanceDays: temp.advanceDays
                                };
                            }
    
                            temp.mcbuReturnAmt = 0;
                            temp.mcbuReturnAmtStr = '-';
                            temp.csfReturnAmt = 0;
                            temp.csfReturnAmtStr = '-';
                            temp.maturedPD = false;
                            temp.maturedPastDue = 0;

                            temp.csfIn = calculateCsfIn(temp, 1);
                            temp.csfInStr = temp.csfIn > 0 ? formatPricePhp(temp.csfIn) : '-';
                            
                            if (!temp?.hasMcbuWithdrawal) {
                                temp.mcbuWithdrawal = 0;
                                temp.mcbuWithdrawalStr = '-';
                            }

                            if (!temp?.hasCsfWithdrawal) {
                                temp.csfWithdrawal = 0;
                                temp.csfWithdrawalStr = '-';
                            }

                            temp.targetCollection = temp.activeLoan;
                            temp.targetCollectionStr = formatPricePhp(temp.targetCollection);
                            if (temp.status === 'completed' && !(temp.loanBalance > 0)) {
                                // already fully paid: no phantom target / payment for pending, reloaner or offset
                                temp.targetCollection = 0;
                                temp.targetCollectionStr = '-';
                                // keep today's payment: only wipe it when the loan was already paid off before today (prior balance <= 0)
                                if (remarks.value?.startsWith('offset') && !(parseFloat(temp.prevData?.loanBalance) > 0)) {
                                    temp.paymentCollection = 0;
                                    temp.paymentCollectionStr = '-';
                                    temp.excess = 0;
                                    temp.excessStr = '-';
                                }
                            }
                            temp.excused = false;
                            temp.delinquent = false;
    
                            if (remarks.value && remarks.value?.startsWith('offset')) {
                                if (parseFloat(temp.loanBalance) !== 0 && !temp?.maturedPD && temp.mcbu < temp.loanBalance && (temp.remarks && temp.remarks?.value != "matured-past due")) {
                                    toast.error("Please enter the full balance before closing the loan account.");
                                    temp.error = true;
                                } else {
                                    if (wasMaturedPD && remarks.value !== 'offset-matured-pd' && !(maturedPdOffsetMcbu(temp) > maturedPdOffsetBalance(temp))) {
                                        temp.error = true;
                                        toast.error("Invalid remarks. Please use For Close/Offset - Matured PD Client remarks.");
                                    } else {
                                        setCloseAccountRemarks('');
                                        setOffsetUseMCBU(false);
                                        setShowRemarksModal(true);
                                        temp.error = false;
                                        setEditMode(true);
        
                                        if (temp.history && (temp.history?.remarks?.value?.startsWith('offset') || temp.history?.remarks?.value?.startsWith('reloaner'))) {
                                            temp.mcbu = temp.prevData.mcbu;
                                            temp.csf = temp.prevData.csf;
                                        }
                                        
                                        if (temp.mcbu !== temp.prevData.mcbu && temp.mcbuCol && temp.mcbuCol > 0) {
                                            temp.mcbu = temp.mcbu - temp.mcbuCol;
                                        }

                                        if (temp.csf !== temp.prevData.csf && temp.csfCollection && temp.csfCollection > 0) {
                                            temp.csf = temp.csf - temp.csfCollection;
                                        }
        
                                        temp.mcbuCol = 0;
                                        temp.mcbuColStr = '-';
                                        temp.csfCollection = 0;
                                        temp.csfCollectionStr = '-';
                                        
                                        let history = {...temp.history};
                                        let prevData = {...temp.prevData};
                                        
                                        if (temp?.maturedPD || temp?.maturedPDPrevTransaction) {
                                            // Matured PD offset: payment = loan balance, set automatically; MCBU (+ CSF) is returned
                                            const mpdBalance = maturedPdOffsetBalance(temp);
                                            // MCBU above the balance with a regular Offset: MCBU pays the balance (payment = balance) and the full MCBU is returned, so the row nets negative
                                            const mpdPayment = mpdBalance; // payment = loan balance (paid by MCBU) for both remarks; the unpaid part is the write-off
                                            temp.paymentCollection = mpdPayment;
                                            temp.paymentCollectionStr = mpdPayment > 0 ? formatPricePhp(mpdPayment) : '-';
                                            prevData.loanBalance = mpdBalance;
                                            prevData.paymentCollection = mpdPayment;
                                            history.paymentCollection = mpdPayment;
                                            history.mcbu = temp.mcbu;
                                            temp.maturedPastDue = remarks.value === 'offset-matured-pd' ? Math.max(mpdBalance - (parseFloat(temp.mcbu) || 0), 0) : 0; // write-off amount
                                            temp.pastDue = 0;
                                            temp.pastDueStr = '-';
                                            temp.fullPayment = temp.loanRelease;
                                            temp.fullPaymentStr = formatPricePhp(temp.fullPayment);
                                            temp.noOfPayments = temp.loanTerms;
                                            temp.noOfPaymentStr = `${temp.loanTerms} / ${temp.loanTerms}`;
                                            temp.noMispayment = 0;
                                            temp.noMispaymentStr = '-';
                                            temp.amountRelease = 0;
                                            temp.amountReleaseStr = '-';
                                            temp.loanBalance = 0;
                                            temp.loanBalanceStr = '-';
                                        } else {
                                            temp.pastDue = 0;
                                            temp.pastDueStr = '-';
                                        }
                                        temp.mcbuReturnAmt = parseFloat(temp.mcbu);
                                        temp.csfReturnAmt = temp.csf;
                                        temp.csfReturnAmtStr = formatPricePhp(temp.csf);

                                        // add mcbu and csf values
                                        temp.mcbuReturnAmt += temp.csf;
                                        temp.mcbuReturnAmtStr = formatPricePhp(temp.mcbuReturnAmt);
                                        
                                        temp.mcbu = 0;
                                        temp.mcbuStr = '-';
                                        temp.mcbuError = false;
                                        temp.csf = 0;
                                        temp.csfStr = '-';
                                        temp.csfError = false;

                                        if (temp?.maturedPD && remarks.value == 'offset-matured-pd') {
                                            prevData.loanBalance = temp.loanBalance;
                                            temp.loanBalance = 0;
                                            temp.loanBalanceStr = '-';
                                        }

                                        if (temp.loanBalance === 0 && temp.paymentCollection === 0 && remarks.value !== 'offset-matured-pd') {
                                            temp.fullPayment = temp?.history?.amountRelease;
                                        }

                                        temp.history = history;
                                        temp.prevData = prevData;

                                        temp = removeCsfIn(temp);
                                    }
                                }
    
                                temp.mispayment = false;
                                temp.mispaymentStr = 'No';
                                setCloseLoan(temp);
                            } else if (remarks.value === "past due") {
                                temp.pastDue = temp.pastDue !== '-' ? temp.pastDue + temp.activeLoan : temp.activeLoan;
                                temp.pastDueStr = formatPricePhp(temp.pastDue);
                                temp.mispayment = false;
                                temp.mispaymentStr = 'No';
                                temp.error = false;
                                temp.excused = true;
                                temp.mcbuError = false;
    
                                if (temp.mcbuCol && temp.mcbuCol > 0) {
                                    temp.mcbu = temp.mcbu - temp.mcbuCol;
                                    temp.mcbuStr = temp.mcbu > 0 ? formatPricePhp(temp.mcbu) : '-';
                                }
    
                                if (safeNumber(temp.csfCollection) > 0) {
                                    temp.csf = temp.csf - temp.csfCollection;
                                    temp.csfStr = temp.csf > 0 ? formatPricePhp(temp.csf) : '-';
                                }
    
                                temp.mcbuCol = 0;
                                temp.mcbuColStr = '-';
                                temp.csfCollection = 0;
                                temp.csfCollectionStr = '-';
                                temp = removeCsfIn(temp);
                            } else if (remarks.value?.startsWith('delinquent') || remarks.value?.startsWith('excused-')) {
                                // Delinquent / Excused rules live in @/lib/remark-rules
                                const delinquentResult = applyDelinquentRemark(temp, remarks.value, { isDaily: false, removeCsfIn });
                                temp = delinquentResult.row;
                                delinquentResult.errors.forEach((msg) => toast.error(msg));
                                delinquentResult.warnings.forEach((msg) => toast.warning(msg));
                            } else if (remarks.value === "past due collection") {
                                // if payment > targetCollection, then put subtract it on the past due amount not on excess
                                if (temp.pastDue > 0 && temp.paymentCollection > temp.activeLoan && !temp?.maturedPD && (parseFloat(temp.paymentCollection) > temp.activeLoan && parseFloat(temp.paymentCollection) % parseFloat(temp.activeLoan) === 0)) {
                                    const pastDueCol = temp.paymentCollection - temp.activeLoan;
                                    if (pastDueCol > temp.pastDue) {
                                        const excessPD = pastDueCol - temp.pastDue;
                                        temp.excess = excessPD;
                                        temp.excessStr = formatPricePhp(temp.excess);
                                        temp.pastDue = 0; 
                                        temp.pastDueStr = '-';
                                    } else {
                                        temp.pastDue = temp.pastDue > 0 ? temp.pastDue - pastDueCol : 0;
                                        temp.pastDueStr = temp.pastDue > 0 ? formatPricePhp(temp.pastDue) : '-';
                                        temp.excess = 0;
                                        temp.excessStr = '-';
                                    }
    
                                    temp.error = false;
                                    temp.mcbuError = false;
                                    temp = removeCsfIn(temp);
                                } else {
                                    temp.error = true;
                                    toast.error("Error occured. Invalid remarks.");
                                }
                            } else if (remarks.value === 'double payment') {
                                if (temp.activeLoan * 2 != temp.paymentCollection || temp.paymentCollection == 0) {
                                    temp.error = true;
                                    toast.error("Invalid remarks. Payment is not double to be considered as double payment.");
                                }
        
                                if (temp.loanBalance <= 0) {
                                    temp.error = true;
                                    toast.error('Invalid remarks. Please mark it as Reloaner or Offset');
                                }

                                temp.csfIn = calculateCsfIn(temp, 2);
                                temp.csfInStr = formatPricePhp(temp.csfIn);
                                if (temp.totalCollection > 0 && temp.csfIn > 0) {
                                    temp.totalCollection = (temp.totalCollection - transactionSettings.minCsfCollection) + temp.csfIn;
                                    temp.totalCollectionStr = formatPricePhp(temp.totalCollection);
                                }
                            } else if (remarks.value === 'advance payment') {
                                if (temp.excess > 0) {
                                    // TODO: Check if collection is divisible by activeLoan
                                    const advanceDays = parseFloat(temp.paymentCollection) / parseFloat(temp.activeLoan);
                                    temp.advanceDays = temp.advanceDays ? temp.advanceDays + (advanceDays - 1) : advanceDays - 1;
                                    temp.error = false;

                                    temp.csfIn = calculateCsfIn(temp, advanceDays);
                                    temp.csfInStr = formatPricePhp(temp.csfIn);
                                    if (temp.totalCollection > 0 && temp.csfIn > 0) {
                                        temp.totalCollection = (temp.totalCollection - transactionSettings.minCsfCollection) + temp.csfIn;
                                        temp.totalCollectionStr = formatPricePhp(temp.totalCollection);
                                    }
                                } else {
                                    temp.error = true;
                                    toast.error("Invalid remarks. There's no excess amount to be considered as advance payment.");
                                }
    
                                if (temp.loanBalance <= 0) {
                                    temp.error = true;
                                    toast.error('Invalid remarks. Please mark it as Reloaner or Offset');
                                }
                            } else if (remarks.value === "excused advance payment") {
                                if (temp.prevData != null) {
                                    temp.targetCollection = temp.prevData.activeLoan;
                                    temp.targetCollectionStr = formatPricePhp(temp.activeLoan);
                                    temp.advanceDays = temp.prevData.advanceDays;
                                } else {
                                    temp.prevData = {
                                        amountRelease: temp.amountRelease,
                                        paymentCollection: temp.paymentCollection,
                                        excess: temp.excess !== '-' ? temp.excess : 0,
                                        loanBalance: temp.loanBalance,
                                        activeLoan: temp.activeLoan,
                                        noOfPayments: temp.noOfPayments,
                                        total: temp.total,
                                        pastDue: temp.pastDue,
                                        advanceDays: temp.advanceDays
                                    };
                                }
    
                                if (temp.advanceDays > 0) {
                                    temp.history = {
                                        ...temp.history,
                                        advanceDays: temp.advanceDays
                                    }
    
                                    if (temp.paymentCollection > 0) {
                                        temp.loanBalance += temp.paymentCollection;
                                        temp.loanBalanceStr = formatPricePhp(temp.loanBalance);
                                        temp.paymentCollection = 0;
                                        temp.paymentCollectionStr = '-';
    
                                        if (temp.mcbuCol > 0) {
                                            temp.mcbu -= temp.mcbuCol;
                                            temp.mcbuStr = formatPricePhp(temp.mcbu);
                                            temp.noOfPayments -= 1;
                                            temp.noOfPaymentStr = temp.noOfPayments + ' / ' + temp.loanTerms;
                                            temp.mcbuCol = 0;
                                            temp.mcbuColStr = '-';
                                        }
                                    }
                                    temp.disableMcbuCol = true;
                                    temp.disableCsfCol = true;
                                    temp.advanceDays = temp.advanceDays - 1;
                                    temp.targetCollection = 0;
                                    temp.targetCollectionStr = '-';
                                    temp.activeLoan = 0;
                                    temp.paymentCollection = 0;
                                    temp.mispayment = false;
                                    temp.mispaymentStr = 'No';
                                    temp.error = false;
                                    temp.mcbuError = false;
                                    temp.csfError = false;

                                    temp = removeCsfIn(temp);
                                } else {
                                    temp.error = true;
                                    toast.error('Error occured. Yesterday transaction is not an Advanced payment');
                                }
                            } else if (remarks?.value?.startsWith('collection-')) {
                                temp.error = false;
    
                                const payment = temp.paymentCollection;
                                const loanBalance = temp.mispayment ? temp.history.loanBalance : temp.loanBalance;
                                const overUnder = loanBalance % temp.activeLoan;
    
                                if (overUnder > 0 && payment > 0) {
                                    const paymentOverUnder = payment % temp.activeLoan;
                                    
                                    if (overUnder === paymentOverUnder || overUnder === payment) {
                                        const newPayment = payment - overUnder;
                                        const noOfPayments = newPayment / temp.activeLoan;
                                        
                                        if (parseFloat(newPayment) > parseFloat(temp.activeLoan)) {
                                            temp.excess = parseFloat(newPayment) - parseFloat(temp.activeLoan);
                                            temp.excessStr = formatPricePhp(temp.excess);
                                            temp.noOfPayments = Math.ceil(parseInt(temp.noOfPayments) + noOfPayments); // whole number, rounded up
                                            const excessMcbu = temp.excess / temp.activeLoan;
                                            const finalMcbu = getWeeklyMinMcbu(temp.group?.weeklyScheduleType, excessMcbu + 1, remarks);
                                            temp.mcbuCol = finalMcbu;
                                            temp.mcbuColStr = formatPricePhp(temp.mcbuCol);
                                            temp.mcbu = temp.mcbu ? parseFloat(temp.mcbu) + temp.mcbuCol : 0 + temp.mcbuCol;
                                            temp.mcbuStr = formatPricePhp(temp.mcbu);
                                        } else if (parseFloat(payment) < parseFloat(temp.activeLoan)) {
                                            temp.excess =  0;
                                            temp.excessStr = '-';
                                            temp.mcbuCol = 0;
                                            temp.mcbuColStr = temp.mcbuCol > 0 ? formatPricePhp(temp.mcbuCol) : '-';
                                            temp.noOfPayments = parseInt(temp.noOfPayments);
                                        } else {
                                            temp.noOfPayments = parseInt(temp.noOfPayments) + 1;
                                            temp.mcbuCol = getWeeklyMinMcbu(temp.group?.weeklyScheduleType, 1, remarks);
                                            temp.mcbuColStr = formatPricePhp(temp.mcbuCol);
                                            temp.mcbu = temp.mcbu ? parseFloat(temp.mcbu) + temp.mcbuCol : 0 + temp.mcbuCol;
                                            temp.mcbuStr = formatPricePhp(temp.mcbu);
                                        }
    
                                        temp.mispayment = false;
                                        temp.mispaymentStr = "No";
                                        if (overUnder !== payment) {
                                            temp.loanBalance -= payment;
                                            temp.loanBalanceStr = formatPricePhp(temp.loanBalance);
                                        }
                                        temp.noOfPaymentStr = temp.noOfPayments + ' / ' + temp.loanTerms;
            
                                        temp = setHistory(temp);
            
                                        if (temp.loanBalance <= 0) {
                                            temp.fullPayment = temp.amountRelease;
                                            temp.fullPaymentStr = formatPricePhp(temp.fullPayment);
                                            temp.loanBalanceStr = 0;
                                            temp.amountRelease = 0;
                                            temp.amountReleaseStr = 0;
                                        }
                                    } else if (overUnder > paymentOverUnder) {
                                        temp.error = true;
                                        toast.error("Invalid remarks. Wrong Overstated/Understated amount added in payment collection.");
                                    } else {
                                        temp.error = true;
                                        toast.error("Invalid remarks. No Overstated/Understated added in payment collection.");
                                    }
                                } else {
                                    temp.error = true;
                                    toast.error("Invalid remarks. No Overstated / Understated in loan balance.");
                                }
                            } else if (remarks.value === 'matured-past due') {
                                if (temp.pastDue && temp.pastDue > 0) {
                                    const today = moment(currentDate);
                                    const endDate = moment(temp.endDate);
        
                                    // if (today.diff(endDate, 'days') > 0) {
                                        const paymentCollection = parseFloat(temp.paymentCollection);
                                        let loanBalance = parseFloat(temp.loanBalance);
        
                                        if (paymentCollection > 0 && temp.prevData.loanBalance != loanBalance) {
                                            loanBalance += paymentCollection;
                                            temp.paymentCollection = 0;
                                            temp.paymentCollectionStr = '-';
                                        }
        
                                        temp.mispayment = false;
                                        temp.mispaymentStr = 'No';
                                        temp.targetCollection = 0;
                                        temp.targetCollectionStr = '-';
                                        temp.activeLoan = 0;
                                        temp.loanBalance = loanBalance;
                                        temp.loanBalanceStr = loanBalance > 0 ? formatPricePhp(loanBalance) : '-';
                                        temp.pastDue = loanBalance;
                                        temp.pastDueStr = formatPricePhp(temp.pastDue);
                                        temp.maturedPD = true;
                                        temp.maturedPastDue = loanBalance;
        
                                        temp.excused = true;
                                        temp.mcbuError = false;
                                        if (temp.mcbuCol && temp.mcbuCol > 0) {
                                            temp.mcbu = temp.mcbu - temp.mcbuCol;
                                            temp.mcbuStr = temp.mcbu > 0 ? formatPricePhp(temp.mcbu) : '-';
                                        }
        
                                        temp.mcbuCol = 0;
                                        temp.mcbuColStr = '-';
                                        
                                        temp.csfError = false;
                                        if (safeNumber(temp.csfCollection) > 0) {
                                            temp.csf = temp.csf - temp.csfCollection;
                                        }
        
                                        temp.csfCollection = 0;

                                        if (temp.csfIn > 0) {
                                            temp = removeCsfIn(temp);
                                        }
                                    // } else {
                                    //     temp.error = true;
                                    //     toast.error(`Invalid remarks. Loan is not yet past ${temp.loanTerms} days.`);
                                    // }
                                } else {
                                    temp.error = true;
                                    toast.error('Invalid remarks. No past due balance.');
                                }
                            } else if (remarks.value === 'matured_past_due_collection') {
                                if (wasMaturedPD) {
                                    temp.maturedPD = true; 
                                    temp.maturedPastDue = prevMaturedPastDue;
                                    temp.mpdc = true;
                                    temp.mispayment = false;
                                    temp.mispaymentStr = 'No';
                                    temp.activeLoan = 0;
                                    temp.targetCollection = 0;
                                    temp.targetCollectionStr = '-';
                                    if (temp.mcbuCol > 0) {
                                        temp.mcbu = temp.mcbu > 0 ? temp.mcbu - temp.mcbuCol : 0;
                                        temp.mcbuStr = formatPricePhp(temp.mcbu);
                                        temp.mcbuCol = 0;
                                        temp.mcbuColStr = '-';
                                    }

                                    if (safeNumber(temp.csfCollection) > 0) {
                                        temp.csf = temp.csf - temp.csfCollection;
                                        temp.csfCollection = 0;
                                    }

                                    temp.paymentCollection = 0;
                                    temp.paymentCollectionStr = '-';

                                    if (temp.csfIn > 0) {
                                        temp = removeCsfIn(temp);
                                    }
                                } else {
                                    temp.error = true;
                                    toast.error('Invalid remarks. Loan not declared as Matured Past Due.');
                                }
                            } else {
                                if (remarks.value === 'reloaner') {
                                    if (temp?.qrSourced && temp?.paymentCollectionQr == temp.paymentCollection) {
                                        // do nothing...
                                    } else {
                                        // Reset mcbu to previous value if there were previous offset/reloaner remarks
                                        if (temp.remarks && (temp?.remarks?.value?.startsWith("reloaner") || temp?.remarks?.value?.startsWith('offset'))) {
                                            if (!temp?.hasMcbuWithdrawal && !temp?.hasCsfWithdrawal) {
                                                const prevMcbu = temp?.prevData?.mcbu ? temp.prevData.mcbu : 0;
                                                temp.mcbu = prevMcbu;
                                            }
                                        }

                                        temp.mcbu = temp.mcbu - safeNumber(temp.mcbuCol);

                                        // Calculate mcbuCol based on payment collection and loan status
                                        temp.mcbuCol = 0;
                                        temp.mcbuColStr = '-';
                                        
                                        // Determine the active loan amount for calculation
                                        const activeLoan = temp.activeLoan > 0 ? temp.activeLoan : (temp?.history?.activeLoan || 0);
                                        if (temp.paymentCollection > 0 && activeLoan > 0) {
                                            // Calculate number of payments made today
                                            const noPaymentsToday = temp.paymentCollection / activeLoan;
                                            // Calculate base MCBU collection
                                            let calculatedMcbuCol = getExpectedMcbu(temp, noPaymentsToday, remarks);
                                            temp.mcbuCol = calculatedMcbuCol;
                                            temp.mcbuColStr = formatPricePhp(temp.mcbuCol);
                                        }

                                        if (temp.status === 'completed' && temp.noOfPayments === temp.loanTerms && temp?.prevData?.noOfPayments === temp.loanTerms) {
                                            temp.mcbuCol = 0;
                                            temp.mcbuColStr = '-';
                                        }

                                        // Add mcbuCol to total MCBU (only if mcbuCol > 0)
                                        if (temp.mcbuCol > 0) {
                                            const currentMcbu = temp.mcbu ? parseFloat(temp.mcbu) : 0;
                                            temp.mcbu = currentMcbu + temp.mcbuCol;
                                            temp.mcbuStr = formatPricePhp(temp.mcbu);
                                        }
                                    }

                                    // Update prevData to include the new mcbuCol
                                    if (temp.prevData) {
                                        temp.prevData = {
                                            ...temp.prevData,
                                            mcbuCol: temp.mcbuCol
                                        };
                                    }
                                }

                                temp.closeRemarks = '';
                                setCloseLoan();
                                temp.error = false;
                                temp.mcbuError = false;
                                temp.csfError = false;
                                temp.mispayment = false;
                                temp.mispaymentStr = 'No';
                            }

                            if (!temp.error) {
                                temp.remarks = remarks;
                                temp._dirty = true;

                                // update the mcbuHistory
                                temp.mcbuHistory = {
                                    mcbu: temp.mcbu,
                                    mcbuCol: temp.mcbuCol
                                }

                                if (temp.history != null) {
                                    temp.history = {
                                        ...temp.history,
                                        remarks: remarks,
                                        // QR rows can arrive with a prior-day history snapshot. Refresh the payoff
                                        // figures from the row; loanBalance/amountRelease from prevData (pre-payment).
                                        ...(temp.qrSourced ? {
                                            collection: safeNumber(temp.paymentCollection),
                                            excess: safeNumber(temp.excess),
                                            loanBalance: temp.prevData?.loanBalance ?? temp.history.loanBalance,
                                            amountRelease: temp.prevData?.amountRelease ?? temp.history.amountRelease
                                        } : {})
                                    }
                                } else {
                                    // setHistory records the CURRENT loanBalance/amountRelease, which for a QR row are
                                    // already post-payment (the API overlay applied it). Use the pre-day values instead.
                                    temp = setHistory(temp, temp.qrSourced ? temp.prevData?.loanBalance : undefined);
                                    if (temp.qrSourced && temp.prevData?.amountRelease != null) {
                                        temp.history.amountRelease = temp.prevData.amountRelease;
                                    }
                                }
                            }
                        }
                    }
                }

                return temp;
            });

            dispatch(setCashCollectionGroup(list));
        }
    }

    const setHistory = (selected, prevLoanBalance) => {
        let temp = JSON.parse(JSON.stringify(selected));

        temp.history = {
            amountRelease: temp.amountRelease,
            loanBalance: prevLoanBalance ? prevLoanBalance : temp.loanBalance,
            activeLoan: temp.activeLoan,
            excess: temp.excess,
            collection: temp.paymentCollection,
            loanCycle: temp.loanCycle,
            remarks: temp.remarks,
            advanceDays: temp.advanceDays
        };

        if (temp.remarks.value?.startsWith('offset')) {
            temp.history.loanCycle = temp.loanCycle;
        }

        return temp;
    }

    const calculateCsfIn = (selected, noOfPayments) => {
        return (csfEnabled && !hasGroupLeader) ? transactionSettings.minCsfCollection * noOfPayments : 0;
    }

    const removeCsfIn = (selected) => {
        let temp = JSON.parse(JSON.stringify(selected));
        if (!hasGroupLeader) {
            temp.totalCollection = temp.totalCollection - temp.csfIn;
            temp.totalCollectionStr = formatPricePhp(temp.totalCollection);
            temp.csfIn = 0;
            temp.csfInStr = '-';
        }
        return temp;
    }
    // ---- end of extracted functions ----

    // value: what the person typed (string) or the picked remark object.
    function change(rows, index, type, value) {
        data = rows;
        reset();
        // remarks get the picked option itself (react-select); numbers get an input-like event
        handlePaymentCollectionChange(type === 'remarks' ? value : { target: { value } }, index, type);
        return result;
    }

    return { change };
}
