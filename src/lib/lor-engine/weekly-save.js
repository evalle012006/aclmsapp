/**
 * src/lib/lor-engine/weekly-save.js
 *
 * Submit-side logic of the weekly LOR page: validation() and the payload that
 * handleSaveUpdate() posts to transactions/cash-collections/save.
 *
 * MECHANICAL EXTRACTION from src/pages/transactions/weekly-cash-collection/client/[uuid].js.
 * The extracted blocks are unchanged; only the network calls, toasts and progress UI
 * stay in the callers. Same rules as weekly-rows.js: keep in sync with the page until
 * its legacy inline code is removed.
 */

function helpers(ctx, deps) {
    const { csfEnabled, transactionSettings, hasGroupLeader, last5DaysOfTheMonth, currentDate } = ctx;
    const { resolveCsfMcbuAddOn, resolveWeeklyMcbuMinimum, LOR_NO_CSF_IN_REMARKS, formatPricePhp } = deps;
    // same as the page's getWeeklyMinMcbu
    const getWeeklyMinMcbu = (weeklyScheduleType, noPayments = 1, remarks = null) =>
        (resolveWeeklyMcbuMinimum(transactionSettings, weeklyScheduleType) * noPayments) + resolveCsfMcbuAddOn({
            csfEnabled,
            settings: transactionSettings,
            noPayments,
            exempt: !!(remarks?.value && LOR_NO_CSF_IN_REMARKS.includes(remarks.value)),
        });
    // same as the page's getPartialPayoffMcbu / isPartialPayoff / getExpectedMcbu / isMcbuWithdrawalAllowed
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
    // same as the page's removeCsfIn
    const removeCsfIn = (selected) => {
        let temp = JSON.parse(JSON.stringify(selected));
        if (!hasGroupLeader) {
            temp.totalCollection = temp.totalCollection - temp.csfIn;
            temp.totalCollectionStr = formatPricePhp(temp.totalCollection);
            temp.csfIn = 0;
            temp.csfInStr = '-';
        }
        return temp;
    };
    return { getWeeklyMinMcbu, getPartialPayoffMcbu, isPartialPayoff, getExpectedMcbu, isMcbuWithdrawalAllowed, removeCsfIn };
}

// Returns a Set of error messages, exactly like the page's validation(draft).
export function validateWeeklyLor(data, draft, ctx, deps) {
    const { csfEnabled, dayName, currentDate } = ctx;
    const { hardRuleMessages, findHardRuleViolations, withClientName, safeNumber, formatPricePhp } = deps;
    const { getWeeklyMinMcbu, getPartialPayoffMcbu, isPartialPayoff, getExpectedMcbu, isMcbuWithdrawalAllowed } = helpers(ctx, deps);

    // ---- extracted body (unchanged) ----
    let errorMsg = new Set();

    // hard rules apply to drafts as well
    hardRuleMessages(findHardRuleViolations(data, { skipPersistedClosed: true, csfEnabled, dayName, checkOverpaymentRemark: true, checkEntryRules: true })).forEach(m => errorMsg.add(m));

    data && data.map(cc => {
        if (cc.status !== 'totals' && cc.status == 'active' && cc?.loanBalance > 0 && !draft && !cc?.maturedPD && (cc?.transferStr == null || cc?.transferStr == '-')) {
            if (cc.group.day === dayName) {
                if (cc.error) {
                    errorMsg.add(withClientName(cc, 'Error occured. Please double check the Actual Collection column.'));
                } else if (parseFloat(cc.paymentCollection) === 0 && !cc.remarks) {
                    errorMsg.add(withClientName(cc, 'Error occured. Please select a remarks for 0 or no payment Actual Collection.'));
                } else if ((parseFloat(cc.paymentCollection) === 0 || (parseFloat(cc.paymentCollection) > 0 && parseFloat(cc.paymentCollection) < parseFloat(cc.activeLoan))) 
                        && (!cc.remarks || (cc.remarks && (!cc.remarks.value?.startsWith('delinquent') && cc.remarks.value !== "past due" && !cc.remarks.value?.startsWith('excused')
                        && !cc.remarks.value?.startsWith('offset-') && cc.remarks.value !== 'offset-unclaimed' && cc.remarks.value !== 'matured-past due' 
                        && !cc.remarks.value?.startsWith('collection-')))) ) {
                    errorMsg.add(withClientName(cc, "Error occured. 0 payment should be mark either PAST DUE, DELINQUENT OR EXCUSED in remarks."));
                } else if ((cc.remarks && cc.remarks.value === "past due") && parseFloat(cc.pastDue) < parseFloat(cc.targetCollection)) {
                    errorMsg.add(withClientName(cc, "Error occured. Past due is less than the target collection."));
                } else if (cc.remarks && (cc.remarks.value === "past due" || cc.remarks.value?.startsWith('excused') || cc.remarks.value?.startsWith('delinquent')) ) {
                    if (cc.paymentCollection > 0 && cc.paymentCollection % 10 !== 0) {
                        errorMsg.add(withClientName(cc, "Error occured. Amount collection is not divisible by 10"));
                    }
                } else if (parseFloat(cc.paymentCollection) > 0 && parseFloat(cc.paymentCollection) < cc.activeLoan 
                        && (!cc.remarks?.value?.startsWith('collection-')) && cc.remarks?.value !== 'offset-unclaimed'
                        && !cc.remarks?.value?.startsWith('offset-')) {
                    errorMsg.add(withClientName(cc, "Actual collection is below the target collection."));
                } else if (parseFloat(cc.paymentCollection) % parseFloat(cc.activeLoan) !== 0 && cc.loanBalance !== 0) {
                    if (cc.remarks && (cc.remarks.value !== "past due" && !cc.remarks.value?.startsWith('excused') && !cc.remarks.value?.startsWith('delinquent') 
                        && !cc.remarks.value?.startsWith('collection-') && cc.remarks.value !== 'matured-past due') && cc.remarks.value !== 'offset-matured-pd' ) {
                        errorMsg.add(withClientName(cc, `Actual collection should be divisible by ${cc.activeLoan}.`));
                    }
                } else if (cc.loanBalance > 0 && parseFloat(cc.paymentCollection) > parseFloat(cc.activeLoan) && (parseFloat(cc.paymentCollection) === (cc.activeLoan * 2) || parseFloat(cc.paymentCollection) > parseFloat(cc.activeLoan * 2)) && cc.loanBalance !== 0) {
                    if (parseFloat(cc.paymentCollection) > parseFloat(cc.activeLoan * 2) && parseFloat(cc.paymentCollection) % parseFloat(cc.activeLoan) === 0 && (!cc.remarks || cc.remarks && cc.remarks.value !== "advance payment" && cc.remarks.value !== "past due collection")) {
                        errorMsg.add(withClientName(cc, `Error occured. Actual collection is a advance payment please set remarks as Advance Payment.`));
                    } else if (parseFloat(cc.paymentCollection) === (cc.activeLoan * 2) && parseFloat(cc.paymentCollection) % parseFloat(cc.activeLoan) === 0 && (!cc.remarks || cc.remarks && cc.remarks.value !== "double payment" && cc.remarks.value !== "advance payment" && cc.remarks.value !== "past due collection")) {
                        errorMsg.add(withClientName(cc, 'Error occured. Actual collection is a double payment please set remarks as Double Payment or Advance Payment.'));
                    }
                } else if (cc.status === "active" && cc.loanBalance === 0 && !cc.remarks ) {
                    errorMsg.add(withClientName(cc, 'Error occured. Please select PENDING, RELOANER or OFFSET remarks for full payment transaction.'));
                }

                if (parseFloat(cc.loanBalance) && (cc.remarks && cc.remarks.value && cc.remarks.value?.startsWith('offset')) && !cc?.maturedPDPrevTransaction) {
                    errorMsg.add(withClientName(cc, 'Error occured. Please input the full balance amount before closing the loan account.'));
                }
            }

            if (cc.mcbuError) {
                errorMsg.add(withClientName(cc, 'Error occured. Please double check the MCBU Collection/Withdrawal column.'));
            } 
            
            if (cc.groupDay === dayName || cc.offsetTransFlag) {
                const minGroupDayMcbu = isPartialPayoff(cc)
                    ? getPartialPayoffMcbu(cc, cc.paymentCollection, cc.remarks)
                    : getWeeklyMinMcbu(cc.group?.weeklyScheduleType, 1, cc.remarks);
                if (!cc.mcbuCol || parseFloat(cc.mcbuCol) < minGroupDayMcbu) {
                    const remarksValue = cc.remarks?.value;
                    const isExemptFromMcbu = remarksValue === 'past due'
                        || remarksValue === 'past due collection'
                        || remarksValue?.startsWith('excused-')
                        || remarksValue?.startsWith('delinquent');

                    if (!cc.remarks || !isExemptFromMcbu) {
                        errorMsg.add(withClientName(cc, 'Error occured. Invalid MCBU Collection.'));
                    }
                } else if (parseFloat(cc.mcbuCol) > minGroupDayMcbu
                    && parseFloat(cc.mcbuCol) % 5 !== 0 && parseFloat(cc.mcbuInterest) === 0) {
                    errorMsg.add(withClientName(cc, 'Error occured. MCBU collection should be divisible by 5.'));
                }
            }

            if (cc.mcbuWithdrawFlag) {
                if (!isMcbuWithdrawalAllowed(cc)) {
                    errorMsg.add(withClientName(cc, "Error occured. MCBU Withdrawal is only allowed on a new release (loan cycle > 1) with status 'tomorrow'."));
                }
                if (!cc.mcbuWithdrawal) {
                    errorMsg.add(withClientName(cc, 'Error occured. Invalid MCBU Withdraw amount.'));
                } else if (parseFloat(cc.mcbuWithdrawal) < 10) {
                    errorMsg.add(withClientName(cc, 'Error occured. MCBU withdrawal amount is less than ₱10.'));
                }
            }

            if (cc.offsetTransFlag) {
                if (!cc.remarks || (cc.remarks && !cc.remarks.value?.startsWith('offset-'))) {
                    errorMsg.add(withClientName(cc, 'Error occured. Only offset transaction allowed.'));
                }
            }

            if (cc.dcmc && cc.remarks?.value == 'delinquent-mcbu' && cc.mcbuCol <= 0) {
                errorMsg.add(withClientName(cc, 'Error occured. Please add MCBU amount.'));
            }

            
            if ((cc.remarks == '' && cc.paymentCollection > 0) && (cc.remarks && ['reloaner', 'double payment', 'advance payment'].includes(cc.remarks?.value))) {
                const noPaymentsToday = cc.paymentCollection / cc.activeLoan;
                const expectedMcbu = getExpectedMcbu(cc, noPaymentsToday, cc.remarks);
                
                if (!cc.mcbuCol) {
                    errorMsg.add(withClientName(cc, `Error occured. No MCBU Collection detected.`));
                } else if (cc.mcbuCol < expectedMcbu) {
                    errorMsg.add(withClientName(cc, `Error occured. MCBU Collection is below the expected amount of ${expectedMcbu}.`));
                }
            }

            if (csfEnabled && cc.csfError && (cc.remarks && (!cc.remarks.value?.startsWith('delinquent') && cc.remarks.value !== "past due" && !cc.remarks.value?.startsWith('excused')))) {
                errorMsg.add(withClientName(cc, 'Error occured. Please double check the CSF Collection column.'));
            }
        } else if (cc.status !== 'totals' && (cc?.transferStr == null || cc?.transferStr == '-')
                // a loan released today has no payoff yet, so it needs no remarks
                && !(cc.status === 'tomorrow' && !cc.fullPaymentDate)
                && (cc.status === 'completed' || (cc?.status !== 'closed' && cc?.loanBalance <= 0)) && (!cc.remarks || (cc.remarks && (cc.remarks.value !== 'pending' && !cc.remarks.value?.startsWith('reloaner') && !cc.remarks.value?.startsWith('offset'))))) {
            errorMsg.add(withClientName(cc, "Invalid remarks. Fullpayment transaction has no remarks. Please set the remarks to RELOANER OR OFFSET."));
        } else if (cc.status == 'completed' && cc.paymentCollection > 0 && (cc.remarks && ['reloaner', 'double payment', 'advance payment'].includes(cc.remarks?.value))) {
            const activeLoan = cc.activeLoan > 0 ? cc.activeLoan : cc.history?.activeLoan;
            const noPaymentsToday = cc.paymentCollection / activeLoan;
            const expectedMcbu = getExpectedMcbu(cc, noPaymentsToday, cc.remarks);

            if (!cc.mcbuCol) {
                errorMsg.add(withClientName(cc, `Error occured. No MCBU Collection detected.`));
            } else if (cc.mcbuCol < expectedMcbu) {
                errorMsg.add(withClientName(cc, `Error occured. MCBU Collection is below the expected amount of ${expectedMcbu}.`));
            }
        }
    });

    return errorMsg;
    // ---- end of extracted body ----
}

// Builds what Submit / Save Draft sends. Returns:
//   interestOnlyRows - rows whose MCBU interest goes to save-mcbu-interest first (caller posts them)
//   dataArr, save, prevDraftDate - as in the page
//   cashCollection   - the body for POST transactions/cash-collections/save (null when save is false)
// ctx: { currentDate, currentTime, currentUser, currentGroup, prevDraft, editMode, csfEnabled, transactionSettings, hasGroupLeader, dayName }
export function buildWeeklySavePayload(data, draft, ctx, deps) {
    const { currentDate, currentTime, currentUser, currentGroup, prevDraft, editMode, dayName } = ctx;
    const { moment, safeNumber, resolveMispayment, rowEditSig, onlyInterestChanged } = deps;
    const { removeCsfIn } = helpers(ctx, deps);
    let save = false;

    // ---- extracted body (unchanged) ----
    let prevDraftDate =  null;
    // Rows already submitted today (persistedClosed, e.g. Reloaner) that only got MCBU interest afterwards.
    // saveV2 would re-apply every accumulator on them (double count), so the interest is saved on its own.
    // Full-payment rows are always draft = false, so this also runs on Save Draft.
    const interestOnlyRows = data.filter(cc => cc._dirty && cc.mcbuInterestFlag && !cc.hasMcbuInterest && safeNumber(cc.mcbuInterest) > 0 && (cc.persistedClosed || (cc._submittedRow && onlyInterestChanged(cc)) || (cc._hasSubmittedCc && cc.status === 'tomorrow')));   // a submitted release (tomorrow) row only ever gets its interest afterwards: saveV2 skips the loan for it
    let dataArr = data.filter(cc => cc.status !== 'open').filter(cc => !!cc._dirty && !cc.persistedClosed && !interestOnlyRows.includes(cc) && !(cc._baseSig && rowEditSig(cc) === cc._baseSig)).map(cc => {
        let temp = JSON.parse(JSON.stringify(cc));
        if (cc.status !== 'totals') {
            temp.groupDay = temp.group?.day ?? currentGroup?.day;
        }

        temp.mcbuCol = temp.mcbuCol ? temp.mcbuCol : 0;
        if (temp.reverted) {
            delete temp.reverted;
            temp.revertedDate = currentDate;
            temp.fromReverted = true;
        }

        delete temp.targetCollectionStr;
        delete temp.amountReleaseStr;
        delete temp.loanBalanceStr;
        delete temp.excessStr;
        delete temp.totalStr;
        delete temp.currentReleaseAmountStr;
        delete temp.fullPaymentStr;
        delete temp.paymentCollectionStr;
        delete temp.noOfPaymentStr;
        if (!draft) {
            delete temp.error;
            delete temp.dcmc;
            delete temp.mpdc;
        }
        delete temp.dirty;
        delete temp._persistedRow;
        delete temp._baseSig;
        delete temp._submittedRow; delete temp._hasSubmittedCc;
        delete temp._submittedSig;
        delete temp.group;
        delete temp.pastDueStr;
        delete temp.groupCashCollections;
        delete temp.loanOfficer;
        delete temp.noMispaymentStr;
        delete temp.mcbuStr;
        delete temp.mcbuColStr;
        delete temp.mcbuWithdrawalStr;
        delete temp.mcbuReturnAmtStr;
        delete temp.mcbuError;
        delete temp.client;
        delete temp.mcbuInterestStr;
        delete temp.otherDay;
        delete temp.transferStr;
        delete temp.selected;

        if (cc?._id) {
            temp.modifiedBy = currentUser._id;
            temp.dateModified = moment(currentDate).format('YYYY-MM-DD');
        } else {
            temp.insertedBy = currentUser._id;
            temp.dateAdded = prevDraft ? temp.dateAdded : currentDate;
        }

        if (temp.previousDraft && !prevDraftDate) {
            prevDraftDate = temp.dateAdded;
        }

        save = true;
        
        if (cc.status === 'active') {
            if (currentUser.role.rep === 4) {
                temp.loId = currentUser._id;
            } else {
                temp.loId = currentGroup && currentGroup.loanOfficerId;
            }

            temp.paymentCollection = parseFloat(temp.paymentCollection);
            temp.loanBalance = parseFloat(temp.loanBalance);
            temp.amountRelease = parseFloat(temp.amountRelease);

            // Untouched unpaid rows on Save Draft are not a mispay yet (no remark chosen); Submit blocks them without a remark.
            if ((!temp.paymentCollection || temp.paymentCollection <= 0) && !draft) {
                temp.mispayment = true;
            }
            temp.mispayment = resolveMispayment(temp);
            if (draft && !(temp.paymentCollection > 0) && !temp.remarks?.value) {
                temp.mispayment = false; // draft, no payment and no remark chosen yet
            }

            if (temp.remarks && temp.remarks.value === 'excused advance payment') {
                temp.activeLoan = 0;
                temp.targetCollection = 0;
                temp.mispayment = false;
            }

            if (temp.remarks && temp.remarks.value === 'delinquent-mcbu') {
                temp.activeLoan = 0;
                temp.targetCollection = 0;
                temp.mispayment = true;
            }

            if (temp.loanBalance <= 0 && temp.remarks?.value !== 'offset-matured-pd') {
                temp.status = temp?.advance ? 'pending' : 'completed';
                temp.fullPaymentDate = currentDate;
            }

            if (temp.status === 'completed' || ((temp.maturedPD || temp.maturedPDPrevTransaction) && temp.remarks?.value == 'offset-matured-pd')) {
                temp.fullPaymentDate = temp.fullPaymentDate ? temp.fullPaymentDate : currentDate;
                if (temp.previousDraft) {
                    temp.fullPaymentDate = temp.dateAdded;
                }
            }
            
            if (typeof temp.remarks === 'object') {
                if (temp.remarks.value && temp.remarks.value?.startsWith('offset')) {
                    temp.status = 'closed';
                    temp.clientStatus = 'offset';
                    temp.closedDate = temp.previousDraft ? temp.dateAdded : currentDate;
                }
            }
        } else if (cc.status == 'completed') {
            if (temp.loanBalance <= 0 && temp.remarks?.value !== 'offset-matured-pd') {
                temp.status = temp?.advance ? 'pending' : 'completed';
            }

            if (temp.paymentCollection > 0) {
                temp.fullPaymentDate = currentDate;
            }
        }

        if (temp?.advance && temp?.status == 'pending' && temp?.loanFor == 'tomorrow' && temp?.dateOfRelease != currentDate) {
            const dateOfRelease = temp?.dateOfRelease ? temp?.dateOfRelease : null;
            let diff = 0;
            if (dateOfRelease) {
                diff = moment(currentDate).diff(dateOfRelease);
            }

            if (diff < 0) {
                temp.status = 'completed';
            }
        }

        // if admin it should not override what it is currently saved
        temp.groupStatus = 'pending';
        temp.draft = temp.loanBalance <= 0 ? false : draft;

        if (prevDraft && !draft) {
            temp.groupStatus = "closed";
        }

        if (!temp.dateAdded) {
            temp.dateAdded = currentDate;
        }

        if (safeNumber(temp.paymentCollection) <= 0 || temp.status == "closed") {
            temp = removeCsfIn(temp);
        }
    
        return temp;   
    }).filter(cc => cc.status !== "totals");

    const overallTotalNetCollection = data.find(cc => cc.status === 'totals')?.totalCollection || 0;

    const rawSelectedGroup = currentGroup || (data.length > 0 ? data[0].group : {});
    const selectedGroup = Array.isArray(rawSelectedGroup) ? rawSelectedGroup[0] : rawSelectedGroup;
    if (selectedGroup && selectedGroup.day !== dayName) {
        dataArr = dataArr.filter(cc => cc.mcbuWithdrawFlag || cc.offsetTransFlag);
    }

    let cashCollection = null;
    if (save) {
        if (editMode) {
            if (prevDraft) {
                const draftArr = dataArr.filter(cc => cc.previousDraft);
                cashCollection = {
                    dateModified: currentDate,
                    modifiedBy: currentUser._id,
                    collection: JSON.stringify(draftArr),
                    currentDate: prevDraftDate,
                    currentTime: currentTime,
                    overallTotalNetCollection: overallTotalNetCollection
                };
            } else {
                cashCollection = {
                    dateModified: currentDate,
                    modifiedBy: currentUser._id,
                    collection: JSON.stringify(dataArr),
                    currentDate: currentDate,
                    currentTime: currentTime,
                    overallTotalNetCollection: overallTotalNetCollection
                };
            }
        } else {
            cashCollection = {
                modifiedBy: currentUser._id,
                collection: JSON.stringify(dataArr),
                mode: 'weekly',
                currentDate: currentDate,
                currentTime: currentTime,
                overallTotalNetCollection: overallTotalNetCollection
            };
        }
    }
    // ---- end of extracted body ----

    return { interestOnlyRows, dataArr, save, prevDraftDate, cashCollection };
}
