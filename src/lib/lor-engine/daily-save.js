/**
 * src/lib/lor-engine/daily-save.js
 *
 * Submit-side logic of the daily LOR page: validation() and the payload that
 * handleSaveUpdate() posts to transactions/cash-collections/save.
 *
 * MECHANICAL EXTRACTION from src/pages/transactions/daily-cash-collection/client/[uuid].js.
 * The extracted blocks are unchanged; only the network calls, toasts and progress UI
 * stay in the callers. Same rules as daily-rows.js: keep in sync with the page until
 * its legacy inline code is removed.
 */

function helpers(ctx, deps) {
    const { csfEnabled, transactionSettings, hasGroupLeader, last5DaysOfTheMonth, currentDate } = ctx;
    const { resolveCsfMcbuAddOn, resolveWeeklyMcbuMinimum, LOR_NO_CSF_IN_REMARKS, formatPricePhp } = deps;
    // same as the page's getDailyMinMcbu
    const getDailyMinMcbu = (noPayments = 1, remarks = null) =>
        (transactionSettings.minDailyMcbuCollection * noPayments) + resolveCsfMcbuAddOn({
            csfEnabled,
            settings: transactionSettings,
            noPayments,
            exempt: !!(remarks?.value && LOR_NO_CSF_IN_REMARKS.includes(remarks.value)),
        });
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
    return { getDailyMinMcbu, removeCsfIn };
}

// Returns a Set of error messages, exactly like the page's validation(draft).
export function validateDailyLor(data, draft, ctx, deps) {
    const { csfEnabled, dayName, currentDate } = ctx;
    const { hardRuleMessages, findHardRuleViolations, withClientName, safeNumber, formatPricePhp } = deps;
    const { getDailyMinMcbu } = helpers(ctx, deps);

    // ---- extracted body (unchanged) ----
    let errorMsg = new Set();

    // hard rules apply to drafts as well
    hardRuleMessages(findHardRuleViolations(data, { skipPersistedClosed: true, csfEnabled, checkOverpaymentRemark: true, checkEntryRules: true })).forEach(m => errorMsg.add(m));

    data && data.map(cc => {
        if (cc.status !== 'totals' && cc.status == 'active' && cc?.loanBalance > 0 && !draft && !cc?.maturedPD && (cc?.transferStr == null || cc?.transferStr == '-')) {
            if (cc.error) {
                errorMsg.add(withClientName(cc, 'Error occured. Please double check the Actual Collection column.'));
            } else if (parseFloat(cc.paymentCollection) === 0 && !cc.remarks) {
                errorMsg.add(withClientName(cc, 'Error occured. Please select a remarks for 0 or no payment Actual Collection.'));
            } else if ((parseFloat(cc.paymentCollection) === 0 || (parseFloat(cc.paymentCollection) > 0 && parseFloat(cc.paymentCollection) < parseFloat(cc.activeLoan))) 
                    && (!cc.remarks || (cc.remarks && (!cc.remarks.value?.startsWith('delinquent') && cc.remarks.value !== "past due" && !cc.remarks.value?.startsWith('excused')
                    && !cc.remarks.value.startsWith('offset-') && cc.remarks.value !== 'offset-unclaimed' && cc.remarks.value !== 'matured-past due' 
                    && !cc.remarks.value?.startsWith('collection-')))) ) {
                errorMsg.add(withClientName(cc, "Error occured. 0 payment should be mark either PAST DUE, DELINQUENT OR EXCUSED in remarks."));
            } else if ((cc.remarks && cc.remarks.value === "past due") && parseFloat(cc.pastDue) < parseFloat(cc.targetCollection)) {
                errorMsg.add(withClientName(cc, "Error occured. Past due is less than the target collection."));
            } else if (cc.remarks && (cc.remarks.value === "past due" || cc.remarks.value?.startsWith('excused') || cc.remarks.value?.startsWith('delinquent')) ) {
                if (cc.paymentCollection > 0 && cc.paymentCollection % 10 !== 0) {
                    errorMsg.add(withClientName(cc, "Error occured. Amount collection is not divisible by 10"));
                }
            } else if (parseFloat(cc.paymentCollection) > 0 && parseFloat(cc.paymentCollection) < cc.activeLoan 
                    && (!cc.remarks?.value.startsWith('collection-')) && cc.remarks?.value !== 'offset-unclaimed'
                    && !cc.remarks?.value.startsWith('offset-')) {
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

            if (cc.mcbuError) {
                errorMsg.add(withClientName(cc, 'Error occured. Please double check the MCBU Collection/Withdrawal column.'));
            }

            if (!cc.mcbuCol || parseFloat(cc.mcbuCol) < getDailyMinMcbu(1, cc.remarks)) {
                if (!cc.remarks || (cc.remarks 
                    && (cc.remarks.value !== 'past due' && cc.remarks.value?.startsWith('excused-')
                    && cc.remarks.value?.startsWith('delinquent') && cc.remarks.value?.startsWith('offset') && cc.remarks.value !== 'past due collection'))) {
                    errorMsg.add(withClientName(cc, 'Error occured. Invalid MCBU Collection.'));
                }
            } else if (parseFloat(cc.mcbuCol) > 5 && parseFloat(cc.mcbuCol) % 5 !== 0 && parseFloat(cc.mcbuInterest) === 0) {
                errorMsg.add(withClientName(cc, 'Error occured. MCBU collection should be divisible by 5.'));
            }

            if (cc.mcbuWithdrawFlag) {
                if (!cc.mcbuWithdrawal || parseFloat(cc.mcbuWithdrawal) > parseFloat(cc.mcbu)) {
                    errorMsg.add(withClientName(cc, 'Error occured. Invalid MCBU Withdraw amount.'));
                } else if (parseFloat(cc.mcbuWithdrawal) < 10) {
                    errorMsg.add(withClientName(cc, 'Error occured. MCBU withdrawal amount is less than ₱10.'));
                }
            }

            if (cc.dcmc && cc.remarks?.value == 'delinquent-mcbu' && cc.mcbuCol <= 0) {
                errorMsg.add(withClientName(cc, 'Error occured. Please add MCBU amount.'));
            }

            if ((cc.remarks == '' && cc.paymentCollection > 0) && (cc.remarks && ['reloaner-cont', 'double payment', 'advance payment'].includes(cc.remarks?.value))) {
                const noPaymentsToday = cc.paymentCollection / cc.activeLoan;
                const expectedMcbu = getDailyMinMcbu(noPaymentsToday, cc.remarks);
                if (!cc.mcbuCol) {
                    errorMsg.add(withClientName(cc, `Error occured. No MCBU Collection detected.`));
                } else if (cc.mcbuCol < expectedMcbu) {
                    errorMsg.add(withClientName(cc, `Error occured. MCBU Collection is below the expected amount of ${expectedMcbu}.`));
                }
            }

            if (csfEnabled && cc.csfError && (cc.remarks && (!cc.remarks.value?.startsWith('delinquent') && cc.remarks.value !== "past due" && !cc.remarks.value?.startsWith('excused')))) {
                errorMsg.add(withClientName(cc, 'Error occured. Please double check the CSF Collection column.'));
            }
        } else if (cc.status !== 'totals' && (cc?.transferStr == null || cc?.transferStr == '-') && (cc.status === 'completed' || (cc?.status !== 'closed' 
                && cc?.loanBalance <= 0)) && (!cc.remarks || (cc.remarks && (cc.remarks.value !== 'pending' && !cc.remarks.value?.startsWith('reloaner') 
                && !cc.remarks.value?.startsWith('offset'))))) {
            errorMsg.add(withClientName(cc, "Invalid remarks. Fullpayment transaction has no remarks. Please set the remarks to RELOANER OR OFFSET."));
        } else if (cc.status == 'completed' && cc.paymentCollection > 0 && (cc.remarks && ['reloaner-cont', 'double payment', 'advance payment'].includes(cc.remarks?.value))) {
            const activeLoan = cc.activeLoan > 0 ? cc.activeLoan : cc.history?.activeLoan;
            const noPaymentsToday = cc.paymentCollection / activeLoan;
            const expectedMcbu = getDailyMinMcbu(noPaymentsToday, cc.remarks);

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
export function buildDailySavePayload(data, draft, ctx, deps) {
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
        temp.mcbuCol = temp.mcbuCol ? temp.mcbuCol : 0;
        if (temp.reverted && !draft) {
            temp.reverted = false;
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
        delete temp._persistedRow;
        delete temp._baseSig;
        delete temp._submittedRow; delete temp._hasSubmittedCc;
        delete temp._submittedSig;
        if (!draft) {
            delete temp.error;
            delete temp.dcmc;
            delete temp.mpdc;
        }
        delete temp._dirty;
        delete temp.group;
        delete temp.pastDueStr;
        delete temp.groupCashCollections;
        delete temp.loanOfficer;
        delete temp.noMispaymentStr;
        delete temp.mcbuStr;
        delete temp.mcbuColStr;
        delete temp.mcbuWithdrawalStr;
        delete temp.mcbuReturnAmtStr;
        delete temp.mcbuInterestStr;
        // delete temp.mcbuDailyWithdrawalStr;
        delete temp.mcbuError;
        delete temp.client;
        delete temp.transferStr;
        delete temp.selected;

        if (cc._id) {
            temp.modifiedBy = currentUser._id;
            temp.dateModified = currentDate;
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

            delete temp.originalMcbu;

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
                temp.status = (temp?.advance && temp?.dateOfRelease == currentDate) ? 'pending' : 'completed';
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

            // if (temp.remarks?.value == 'reloaner-cont' && temp.mcbu < 600) {
            //     temp.mcbu = 600;
            // }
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
                mode: 'daily',
                currentDate: currentDate,
                currentTime: currentTime,
                overallTotalNetCollection: overallTotalNetCollection
            };
        }
    }
    // ---- end of extracted body ----

    return { interestOnlyRows, dataArr, save, prevDraftDate, cashCollection };
}
