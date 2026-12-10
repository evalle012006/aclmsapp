/**
 * src/lib/lor-engine/weekly-rows.js
 *
 * Builds the weekly LOR (group collection sheet) rows from the
 * get-loan-by-group-cash-collection response.
 *
 * MECHANICAL EXTRACTION of loadCashCollections() in
 * src/pages/transactions/weekly-cash-collection/client/[uuid].js (the block inside `if (response.success)`).
 * The body below is that code unchanged; the page's React setters are replaced by the
 * shims at the top, which record the last value each one was called with (the same
 * final state React ends up with).
 *
 * Used by the page when NEXT_PUBLIC_LOR_ENGINE=shared, and by the staff mobile app
 * (aclmsapp). The page keeps its inline copy for the default (legacy) mode, so ANY
 * change to the page's row logic must be made here too until legacy mode is removed.
 *
 * No imports: everything comes in through `deps` (see lms-deps.js), so the file can be
 * copied as-is into the mobile app and unit-tested with plain node.
 */

export function buildWeeklyLorRows(response, ctx, deps) {
    const { date, type, currentDate, csfEnabledNow, transactionSettings, loanState, dayName, isWeekend, isHoliday } = ctx;
    const {
        moment, formatPricePhp, safeNumber, normalizeCoMaker, UppercaseFirstLetter, hasValidGroupLeader,
        resolveMispayment, restoreRemarkFlags, mergeReloanRows, LOR_NO_CSF_IN_REMARKS, rowEditSig, hasActionablePreSaveRow,
    } = deps;
    // the page reads its `loan` state in the offset branch; kept as-is
    const loan = loanState;

    // The page assigns `coMaker = '-'` (TCG row with a collection today) without declaring it.
    // In a strict ES module that throws a ReferenceError; declared here so the shared path
    // doesn't crash. The value is never read.
    let coMaker;

    const effects = {};
    const setEditMode = (v) => { effects.editMode = v; };
    const setGroupSummaryIsClose = (v) => { effects.groupSummaryIsClose = v; };
    const setHasGroupLeader = (v) => { effects.hasGroupLeader = v; };
    const setHasDraft = (v) => { effects.hasDraft = v; };
    const setDraftsCollection = (v) => { effects.draftsCollection = v; };
    const setPrevDraft = (v) => { effects.prevDraft = v; };
    const setRevertMode = (v) => { effects.revertMode = v; };

    // ---- extracted body (unchanged) ----
    let cashCollection = [];
    let selectedGroup = response.data.collection.length > 0 ? response.data.collection[0].group : {};
    let dataCollection = response.data.collection;
    let transactionStatus;
    if (type === 'filter') {
        dataCollection = dataCollection.filter(cc => cc.loanId !== null );
        transactionStatus = dataCollection.filter(cc => cc.status !== 'pending').filter(cc => cc.groupStatus === 'closed');
    } else {
        transactionStatus = dataCollection.filter(cc => cc.status !== 'pending').filter(cc => cc?.current[0]?.groupStatus === 'closed');
    }

    // A group that is already closed (or viewed on a past date) is read-only until it is reopened.
    const groupIsClosed = !(transactionStatus.length === 0 && (!date || currentDate === date));

    if (transactionStatus.length === 0 && (!date || currentDate === date)) {
        setEditMode(true);
        setGroupSummaryIsClose(false);

        if (selectedGroup && selectedGroup.day !== dayName) {
            setEditMode(false);
        }
    } else {
        setEditMode(false);
        setGroupSummaryIsClose(true);
    }

    if (dataCollection.length === 0) {
        setEditMode(false);
        setGroupSummaryIsClose(true);
    }

    const currentCollections = dataCollection.filter(cc => !!cc.current?.[0]);
    if (currentCollections.length == dataCollection.length) {
        // setEditMode(false);
    }
    
    dataCollection.map(cc => {
        // Parse loan-level remarks if it comes back as a string
        if (cc.remarks && typeof cc.remarks === 'string') {
            try { cc.remarks = JSON.parse(cc.remarks); } catch (e) { cc.remarks = null; }
        }

        let collection;
        let transferStr = '-';
        if ((cc?.transferred == true && cc.transferredDate == currentDate) || ((cc?.transfer == true && cc.transferDate == currentDate) && cc?.current?.length == 0)) {
            let numMispayment = cc.mispayment > 0 ? cc.mispayment + ' / ' + cc.loanTerms : '-';
            if (date) {
                numMispayment = cc.noMispayment > 0 ? cc.noMispayment + ' / ' + cc.loanTerms : '-';
            }
            let activeLoan = 0;
            let excess = 0;
            let paymentCollection = 0;
            let mcbuCol = 0;
            let mcbu = 0;
            let mcbuWithdrawal = cc.mcbuWithdrawal;
            let mcbuReturnAmt = cc.mcbuReturnAmt;
            let amountRelease = 0;
            let loanBalance = 0;
            let mispayment = false;
            // let coMaker = (cc.coMaker && typeof cc.coMaker == 'number') ? cc.coMaker : '-';
            let currentReleaseAmount = 0;
            let noOfPayments = cc.noOfPayments;
            let fullPayment = cc.fullPayment.length > 0 ? cc.fullPayment[0].fullPaymentAmount : 0;
            let csf = 0;
            let csfCollection = 0;
            let csfWithdrawal = 0;
            let csfReturnAmt = 0;
            let csfIn = 0;
            if (cc.current.length > 0) {
                const current = cc.current[0];
                mispayment = current.mispayment;
                if (cc?.transfer) {
                    transferStr = 'TCR';
                    mcbu = current.mcbu;
                    amountRelease = current.amountRelease;
                    loanBalance = current.loanBalance;
                    numMispayment = '';
                    csf = current.csf;
                }

                if (cc?.transferred) {
                    transferStr = 'TCG';
                    mcbuCol = current.mcbuCol;
                    mcbuWithdrawal = current.mcbuWithdrawal;
                    mcbuReturnAmt = current.mcbuReturnAmt;
                    activeLoan = cc.fullPaymentDate ? cc.history.activeLoan : cc.activeLoan;
                    excess = cc.fullPaymentDate ? cc.history.excess : cc.excess;
                    paymentCollection = cc.fullPaymentDate ? cc.history.collection : cc.paymentCollection;
                    coMaker = '-';
                    csfCollection = current.csfCollection;
                    csfWithdrawal = current.csfWithdrawal;
                    csfReturnAmt = current.csfReturnAmt;
                    csfIn = current.csfIn;
                }

                if (current.status == "tomorrow") {
                    activeLoan = (current.transferred && current.paymentCollection == 0)? 0 : current.activeLoan;
                    currentReleaseAmount = current.transferred ? current.currentReleaseAmount : 0;
                }

                if (current.status == 'tomorrow' || current.status == 'pending') {
                    noOfPayments = cc.loanTerms || 24;
                }
            } else {
                mispayment = cc.mispayment;
                if (cc?.transfer) {
                    transferStr = 'TCR';
                    mcbu = cc.mcbu;
                    amountRelease = cc.amountRelease;
                    loanBalance = cc.loanBalance;
                    numMispayment = '';
                    fullPayment = 0;
                    csf = cc.csf;
                }

                if (cc?.transferred) {
                    transferStr = 'TCG';
                    mcbuCol = cc.mcbuCol;
                    mcbuWithdrawal = cc.mcbuWithdrawal;
                    mcbuReturnAmt = cc.mcbuReturnAmt;
                    csfCollection = cc.csfCollection;
                    csfWithdrawal = cc.csfWithdrawal;
                    csfReturnAmt = cc.csfReturnAmt;
                    if (cc.status == 'active') {
                        activeLoan = cc.activeLoan;
                        excess = cc.excess;
                        paymentCollection = cc.paymentCollection;
                    } else {
                        activeLoan = cc?.history?.activeLoan ? cc.history.activeLoan : cc.activeLoan;
                        excess = cc?.history?.excess > 0 ? cc.history.excess : cc.excess;
                        paymentCollection = cc?.history?.collection ? cc.history.collection : 0;
                    }

                    if (cc.status == 'tomorrow' || cc.status == 'pending') {
                        noOfPayments = cc.loanTerms || 24;
                    }

                    if (cc.status == "tomorrow") {
                        currentReleaseAmount = cc.currentReleaseAmount;
                    }
                }
            }

            collection = {
                ...cc,
                group: cc.group,
                coMaker: normalizeCoMaker(cc.coMaker),
                loId: cc.loId,
                loanId: cc.loanId,
                branchId: cc.branchId,
                groupId: cc.groupId,
                groupName: cc.groupName,
                clientId: cc.clientId,
                slotNo: cc.slotNo,
                groupLeader: cc.client.groupLeader,
                fullName: cc.transfer ? cc.client.lastName + ', ' + cc.client.firstName : '-',
                loanCycle: cc.transfer ? cc?.history?.loanCycle ? cc?.history?.loanCycle : cc.loanCycle : '-',
                mispayment: mispayment,
                mispaymentStr: mispayment ? "Yes" : "No",
                noMispayment: date ? cc.noMispayment : cc.mispayment,
                noMispaymentStr: numMispayment,
                collection: 0,
                excess: excess,
                excessStr: excess > 0 ? formatPricePhp(excess) : '-',
                total: 0,
                totalStr: '-',
                noOfPayments: noOfPayments,
                noOfPaymentStr: noOfPayments + ' / ' + cc.loanTerms,
                activeLoan: activeLoan,
                targetCollection: activeLoan,
                targetCollectionStr: activeLoan > 0 ? formatPricePhp(activeLoan) : '-',
                mcbu: cc.transferred ? 0 : mcbu,
                mcbuStr: (cc.transfer && mcbu > 0) ? formatPricePhp(mcbu) : '-',
                mcbuCol: mcbuCol ,
                mcbuColStr: mcbuCol > 0 ? formatPricePhp(mcbuCol) : '-',
                mcbuWithdrawal: mcbuWithdrawal,
                mcbuWithdrawalStr: mcbuWithdrawal > 0 ? formatPricePhp(mcbuWithdrawal) : '-',
                mcbuReturnAmt: mcbuReturnAmt > 0 ? mcbuReturnAmt : 0,
                mcbuReturnAmtStr: mcbuReturnAmt > 0 ? formatPricePhp(mcbuReturnAmt) : '-',
                mcbuInterest: cc.mcbuInterest ? cc.mcbuInterest : 0,
                mcbuInterestStr: cc.mcbuInterest > 0 ? formatPricePhp(cc.mcbuInterest) : '-',
                amountRelease: amountRelease,
                amountReleaseStr: amountRelease > 0 ? formatPricePhp(amountRelease) : '-',
                loanBalance: loanBalance,
                loanBalanceStr: loanBalance > 0 ? formatPricePhp(loanBalance) : '-',
                paymentCollection: paymentCollection,
                paymentCollectionStr: paymentCollection > 0 ? formatPricePhp(paymentCollection) : '-',
                occurence: cc.group.occurence,
                currentReleaseAmount: currentReleaseAmount,
                currentReleaseAmountStr: currentReleaseAmount > 0 ? formatPricePhp(currentReleaseAmount) : '-',
                fullPayment: fullPayment,
                fullPaymentStr: fullPayment > 0 ? formatPricePhp(fullPayment) : '-',
                remarks: cc.remarks ? cc.remarks : '',
                pastDue: cc.pastDue ? cc.pastDue : 0,
                pastDueStr: cc.pastDue ? formatPricePhp(cc.pastDue) : '-',
                clientStatus: cc.client.status ? cc.client.status : '-',
                delinquent: cc.client.delinquent,
                fullPaymentDate: cc.fullPaymentDate ? cc.fullPaymentDate : null,
                history: cc.history,
                prevData: cc.prevData,
                loanTerms: cc.loanTerms,
                transferStr: transferStr,
                csf: csf,
                csfStr: safeNumber(csf) > 0 ? formatPricePhp(csf) : '-',
                csfCollection: csfCollection,
                csfCollectionStr: csfCollection > 0 ? formatPricePhp(csfCollection) : '-',
                csfWithdrawal: csfWithdrawal,
                csfWithdrawalStr: csfWithdrawal > 0 ? formatPricePhp(csfWithdrawal) : '-',
                csfReturnAmt: csfReturnAmt,
                csfReturnAmtStr: csfReturnAmt > 0 ? formatPricePhp(csfReturnAmt) : '-',
                csfIn: csfIn,
                csfInStr: csfIn > 0 ? formatPricePhp(csfIn) : '-',
                maturedPD: cc.maturedPD,
                maturedPDPrevTransaction: cc.maturedPD,
                editHistory: cc.editHistory ? cc.editHistory : [],
            }

            if (cc?.transferred && loanBalance > 0) {
                collection.transferred = true;
            }
            // setEditMode(false);
        } else {
            if (cc.status === "tomorrow" || cc.status === "pending") { // only when filter
                let numMispayment = 0;
                if (date) {
                    numMispayment = cc.noMispayment && cc.noMispayment !== '-' ? cc.noMispayment : 0;
                } else {
                    numMispayment = cc.mispayment ? cc.mispayment : 0;
                }
                collection = {
                    ...cc,
                    group: cc.group,
                    coMaker: normalizeCoMaker(cc.coMaker),
                    loanId: cc.loanId,
                    branchId: cc.branchId,
                    loId: cc.loId,
                    groupId: cc.groupId,
                    groupName: cc.groupName,
                    clientId: cc.clientId,
                    slotNo: cc.slotNo,
                    groupLeader: cc.client.groupLeader,
                    fullName: cc.client.lastName + ', ' + cc.client.firstName,
                    loanCycle: cc.loanCycle,
                    mispayment: '-',
                    mispaymentStr: '-',
                    noMispayment: numMispayment,
                    noMispaymentStr: numMispayment > 0 ? numMispayment + ' / ' + cc.loanTerms : '-',
                    collection: 0,
                    excess: cc.excess > 0 ? cc.excess : 0,
                    excessStr: cc.excess > 0 ? formatPricePhp(cc.excess) : '-',
                    total: 0,
                    totalStr: '-',
                    noOfPayments: '-',
                    noOfPaymentStr: '-',
                    mcbu: cc.mcbu,
                    mcbuStr: cc.mcbu > 0 ? formatPricePhp(cc.mcbu) : '-',
                    mcbuCol: cc.mcbuCol,
                    mcbuColStr: cc.mcbuCol > 0 ? formatPricePhp(cc.mcbuCol) : '-',
                    mcbuWithdrawal: cc.mcbuWithdrawal,
                    mcbuWithdrawalStr: cc.mcbuWithdrawal > 0 ? formatPricePhp(cc.mcbuWithdrawal) : '-',
                    mcbuReturnAmt: cc.mcbuReturnAmt,
                    mcbuReturnAmtStr: cc.mcbuReturnAmt > 0 ? formatPricePhp(cc.mcbuReturnAmt) : '-',
                    mcbuInterest: cc.mcbuInterest ? cc.mcbuInterest : 0,
                    mcbuInterestStr: cc.mcbuInterest > 0 ? formatPricePhp(cc.mcbuInterest) : '-',
                    activeLoan: '-',
                    targetCollection: cc.prevData != null ? cc.prevData.activeLoan : 0,
                    targetCollectionStr: cc.prevData != null ? formatPricePhp(cc.prevData.activeLoan) : 0,
                    amountRelease: '-',
                    amountReleaseStr: '-',
                    loanBalance: '-',
                    loanBalanceStr: '-',
                    paymentCollection: cc.paymentCollection,
                    paymentCollectionStr: cc.paymentCollection > 0 ? formatPricePhp(cc.paymentCollection) : '-',
                    occurence: cc.group.occurence,
                    currentReleaseAmount: cc.currentReleaseAmount,
                    currentReleaseAmountStr: formatPricePhp(cc.currentReleaseAmount),
                    fullPayment: (cc.prevData != null && cc.fullPayment.length > 0) ? cc.fullPayment[0].fullPaymentAmount : 0,
                    fullPaymentStr: (cc.prevData != null && cc.fullPayment.length > 0) ? formatPricePhp(cc.fullPayment[0].fullPaymentAmount) : '-',
                    remarks: cc.remarks ? cc.remarks : '',
                    pastDue: cc.pastDue ? cc.pastDue : 0,
                    pastDueStr: cc.pastDue ? formatPricePhp(cc.pastDue) : '-',
                    clientStatus: cc.client.status ? cc.client.status : '-',
                    delinquent: cc.client.delinquent,
                    fullPaymentDate: cc.fullPaymentDate ? cc.fullPaymentDate : null,
                    history: cc.history,
                    prevData: cc.prevData,
                    loanTerms: cc.loanTerms,
                    otherIncome: cc.otherPassbookCollection + cc.otherPictureCollection,
                    csf: safeNumber(cc.csf),
                    csfStr: safeNumber(cc.csf) > 0 ? formatPricePhp(cc.csf) : '-',
                    csfCollection: cc.csfCollection,
                    csfCollectionStr: cc.csfCollection > 0 ? formatPricePhp(cc.csfCollection) : '-',
                    csfWithdrawal: cc.csfWithdrawal,
                    csfWithdrawalStr: cc.csfWithdrawal > 0 ? formatPricePhp(cc.csfWithdrawal) : '-',
                    csfReturnAmt: cc.csfReturnAmt,
                    csfReturnAmtStr: cc.csfReturnAmt > 0 ? formatPricePhp(cc.csfReturnAmt) : '-',
                    maturedPD: cc.maturedPD,
                    maturedPDPrevTransaction: cc.maturedPD,
                    editHistory: cc.editHistory ? cc.editHistory : [],
                }

                setEditMode(false);
            } else if (cc.status === "closed" || cc?.current?.some(cur => cur?.transfer !== true && cur?.status === "closed")) {
                // Today's cashCollection is closed (offset) even if the loan row was never flipped to 'closed'
                let numMispayment = cc.mispayment > 0 ? cc.mispayment + ' / ' + cc.loanTerms : '-';
                if (date) {
                    numMispayment = cc.noMispayment > 0 ? cc.noMispayment + ' / ' + cc.loanTerms : '-';
                }
                let activeLoan = 0;
                let paymentCollection = 0;
                let mcbuCol = 0;
                let mcbu = cc.mcbu;
                let mcbuWithdrawal = cc.mcbuWithdrawal;
                let mcbuReturnAmt = cc.mcbuReturnAmt;
                let amountRelease = 0;
                let loanBalance = 0;
                let mispayment = false;
                let prevData = cc.prevData;
                let draft = false;
                let reverted = false;
                let remarks = cc.remarks ? cc.remarks : (cc.history?.remarks || '');
                let ccId = cc._id;
                let loanId = cc._id;
                let csf = cc.csf;
                let csfCollection = cc.csfCollection;
                let csfWithdrawal = cc.csfWithdrawal;
                let csfIn = 0;
                let admissionCollection = loan?.admissionCollection ?? 0;
                let lrfCollection = loan?.lrfCollection ?? 0;
                let cbhbCollection = loan?.cbhbCollection ?? 0;
                let addHospitalization = loan?.addHospitalization ?? 0;
                let otherPassbookCollection = loan?.otherPassbookCollection ?? 0;
                let otherPictureCollection = loan?.otherPictureCollection ?? 0;
                let otherIncome = (loan?.otherPassbookCollection ?? 0) + (loan?.otherPictureCollection ?? 0);
                
                if (cc?.current?.length > 0) {
                    const current = cc.current.find(cur => cur?.transfer !== true);
                    if (current) {
                        if (current?.transferred) {
                            amountRelease = current.amountRelease;
                            loanBalance = current.loanBalance;
                            mispayment = current.mispayment;
                        }

                        mcbu = current.mcbu;
                        mcbuCol = current.mcbuCol;
                        mcbuWithdrawal = current.mcbuWithdrawal;
                        mcbuReturnAmt = current.mcbuReturnAmt;
                        prevData = current.prevData;
                        draft = current.draft;
                        reverted = current.reverted;
                        remarks = current.remarks ? current.remarks : '';
                        ccId = current._id;
                        loanId = current.loanId;
                        csf = current.csf;
                        csfCollection = current.csfCollection;
                        csfWithdrawal = current.csfWithdrawal;
                        csfIn = current.csfIn;
                        admissionCollection = current.admissionCollection;
                        lrfCollection = current.lrfCollection;
                        cbhbCollection = current.cbhbCollection;
                        addHospitalization = current.addHospitalization;
                        otherPassbookCollection = current.otherPassbookCollection;
                        otherPictureCollection = current.otherPictureCollection;
                        otherIncome = current.otherPassbookCollection + current.otherPictureCollection;
                    }
                }

                if (cc.maturedPD) {
                    amountRelease = cc.amountRelease;
                    paymentCollection = cc?.current?.length > 0 ? cc.current[0].paymentCollection : cc.paymentCollection;
                }

                if (!cc?.maturedPD) {
                    activeLoan = cc?.history?.activeLoan ? cc.history.activeLoan : cc.activeLoan;
                    // Closed/offset today: today's saved row is the source of truth for what was collected.
                    // loan.history is only refreshed on a full payoff, so an offset with no payment would
                    // otherwise show the previous transaction's amount.
                    const todayRow = cc?.current?.find(cur => cur?.transfer !== true);
                    paymentCollection = (todayRow && todayRow.paymentCollection != null)
                        ? todayRow.paymentCollection
                        : (cc?.history?.collection ? cc.history.collection : 0);
                }
                
                collection = {
                    ...cc,
                    status: 'closed',
                    _id: ccId,
                    loanId: loanId,
                    group: cc.group,
                    coMaker: normalizeCoMaker(cc.coMaker),
                    loId: cc.loId,
                    branchId: cc.branchId,
                    groupId: cc.groupId,
                    groupName: cc.groupName,
                    clientId: cc.clientId,
                    slotNo: cc.slotNo,
                    groupLeader: cc.client.groupLeader,
                    fullName: cc.client.lastName + ', ' + cc.client.firstName,
                    loanCycle: cc.history?.loanCycle,
                    mispayment: mispayment,
                    mispaymentStr: mispayment ? "Yes" : "No",
                    noMispayment: date ? cc.noMispayment : cc.mispayment,
                    noMispaymentStr: numMispayment,
                    collection: 0,
                    excess: cc.history?.excess > 0 ? cc.history?.excess : 0,
                    excessStr: cc.history?.excess > 0 ? formatPricePhp(cc.history?.excess) : '-',
                    total: 0,
                    totalStr: '-',
                    noOfPayments: cc.noOfPayments,
                    noOfPaymentStr: cc.noOfPayments + ' / ' + cc.loanTerms,
                    mcbu: mcbu,
                    mcbuStr: mcbu > 0 ? formatPricePhp(mcbu) : '-',
                    mcbuCol: mcbuCol ,
                    mcbuColStr: mcbuCol > 0 ? formatPricePhp(mcbuCol) : '-',
                    mcbuWithdrawal: mcbuWithdrawal,
                    mcbuWithdrawalStr: mcbuWithdrawal > 0 ? formatPricePhp(mcbuWithdrawal) : '-',
                    mcbuReturnAmt: mcbuReturnAmt,
                    mcbuReturnAmtStr: mcbuReturnAmt > 0 ? formatPricePhp(mcbuReturnAmt) : '-',
                    mcbuInterest: cc.mcbuInterest ? cc.mcbuInterest : 0,
                    mcbuInterestStr: cc.mcbuInterest > 0 ? formatPricePhp(cc.mcbuInterest) : '-',
                    activeLoan: activeLoan,
                    targetCollection: activeLoan,
                    targetCollectionStr: activeLoan > 0 ? formatPricePhp(activeLoan) : '-',
                    amountRelease: amountRelease,
                    amountReleaseStr: amountRelease > 0 ? formatPricePhp(amountRelease) : '-',
                    loanBalance: loanBalance,
                    loanBalanceStr: loanBalance > 0 ? formatPricePhp(loanBalance) : '-',
                    paymentCollection: paymentCollection,
                    paymentCollectionStr: paymentCollection > 0 ? formatPricePhp(paymentCollection) : '-',
                    occurence: cc.group.occurence,
                    currentReleaseAmount: 0,
                    currentReleaseAmountStr: '-',
                    fullPayment: cc.fullPayment.length > 0 ? cc.fullPayment[0].fullPaymentAmount : 0,
                    fullPaymentStr: cc.fullPayment.length > 0 ? formatPricePhp(cc.fullPayment[0].fullPaymentAmount) : '-',
                    remarks: remarks,
                    pastDue: cc.pastDue ? cc.pastDue : 0,
                    pastDueStr: cc.pastDue ? formatPricePhp(cc.pastDue) : '-',
                    clientStatus: cc.client.status ? cc.client.status : '-',
                    delinquent: cc.client.delinquent,
                    fullPaymentDate: cc.fullPaymentDate ? cc.fullPaymentDate : null,
                    history: cc.history,
                    prevData: prevData,
                    loanTerms: cc.loanTerms,
                    draft: draft,
                    reverted: reverted,
                    otherIncome: cc.otherPassbookCollection + cc.otherPictureCollection,
                    csf: safeNumber(cc.csf),
                    csfStr: safeNumber(cc.csf) > 0 ? formatPricePhp(cc.csf) : '-',
                    csfCollection: csfCollection,
                    csfCollectionStr: csfCollection > 0 ? formatPricePhp(csfCollection) : '-',
                    csfWithdrawal: csfWithdrawal,
                    csfWithdrawalStr: csfWithdrawal > 0 ? formatPricePhp(csfWithdrawal) : '-',
                    csfIn: csfIn,
                    csfInStr: csfIn > 0 ? formatPricePhp(csfIn) : '-',
                    admissionCollection: admissionCollection,
                    lrfCollection: lrfCollection,
                    cbhbCollection: cbhbCollection,
                    addHospitalization: addHospitalization,
                    otherPassbookCollection: otherPassbookCollection,
                    otherPictureCollection: otherPictureCollection,
                    otherIncome: otherIncome,
                    maturedPD: cc.maturedPD,
                    maturedPDPrevTransaction: cc.maturedPD,
                    editHistory: cc.editHistory ? cc.editHistory : [],
                }

                // loaded as already closed (offset saved earlier): history, never re-sent on Submit
                collection.persistedClosed = true;

                if (loanBalance > 0) {
                    collection.transferred = true;
                }
                setEditMode(false);
            } else if (cc.status !== "closed" || (type !== 'filter' && cc?.current?.length < 2)) {
                let noPaymentsStr = (cc.status === "active" || (cc.status === "completed" && cc.fullPaymentDate === currentDate)) ? cc.noOfPayments + ' / ' + cc.loanTerms : '-';
                let numMispayment = cc.mispayment > 0 ? cc.mispayment + ' / ' + cc.loanTerms : '-';
                let noMispayment = date ? cc.noMispayment ? cc.noMispayment : 0 : cc.mispayment;
                if (date) {
                    numMispayment = cc.noMispayment > 0 ? cc.noMispayment + ' / ' + cc.loanTerms : '-';
                }

                let activeLoan = cc.activeLoan;
                let mispaymentStr = (cc.status === "active" || (cc.status === "completed" && cc.fullPaymentDate === currentDate)) ? 'No' : '-';
                if (cc?.transfer && cc?.transferDate === currentDate) {
                    numMispayment = '';
                    noMispayment = 0;
                    mispaymentStr = '-';
                    noPaymentsStr = '-';
                    activeLoan = 0;
                }

                let history = cc.history;
                if (cc.status == "completed" && cc.fullPaymentDate !== currentDate) {
                    history = {
                        amountRelease: history?.amountRelease,
                        loanBalance: 0,
                        activeLoan: 0,
                        excess: 0,
                        collection: 0,
                        remarks: history?.remarks,
                        advanceDays: 0
                    }
                }

                let remarks = cc.remarks ? cc.remarks : "";
                if (cc.status == "completed") {
                    if (type !== 'filter') {
                        remarks = "";
                    } else {
                        remarks = cc.history?.remarks;
                    }
                }

                if (cc?.maturedPD) {
                    remarks = cc.history?.remarks;
                }
                
                collection = {
                    client: cc.client,
                    groupLeader: cc.client.groupLeader,
                    coMaker: normalizeCoMaker(cc.coMaker),
                    group: cc.group,
                    loanId: cc._id,
                    loId: cc.loId,
                    branchId: cc.branchId,
                    groupId: cc.groupId,
                    groupName: cc.groupName,
                    clientId: cc.clientId,
                    slotNo: cc.slotNo,
                    fullName: cc.client.lastName + ', ' + cc.client.firstName,
                    loanCycle: cc.loanCycle,
                    mispayment: false,
                    mispaymentStr: mispaymentStr,
                    noMispayment: noMispayment,
                    noMispaymentStr: numMispayment,
                    collection: 0,
                    excess: cc.excess,
                    excessStr: cc.excess > 0 ? formatPricePhp(cc.excess) : '-',
                    total: 0,
                    totalStr: '-',
                    noOfPayments: (cc.status === "active" || (cc.status === "completed" && cc.fullPaymentDate === currentDate)) ? cc.noOfPayments : 0,
                    noOfPaymentStr: noPaymentsStr,
                    mcbu: cc.mcbu,
                    mcbuStr: cc.mcbu > 0 ? formatPricePhp(cc.mcbu) : '-',
                    mcbuCol: cc.mcbuCol,
                    mcbuColStr: cc.mcbuCol > 0 ? formatPricePhp(cc.mcbuCol) : '-',
                    mcbuWithdrawal: type == 'filter' ? cc.mcbuWithdrawal :  0,
                    mcbuWithdrawalStr: type == 'filter' ? formatPricePhp(cc.mcbuWithdrawal) : '-',
                    mcbuReturnAmt: type == 'filter' ? cc.mcbuReturnAmt : 0,
                    mcbuReturnAmtStr: type == 'filter' ? formatPricePhp(cc.mcbuReturnAmt) : '-',
                    mcbuInterest: 0,
                    mcbuInterestStr: '-',
                    activeLoan: activeLoan,
                    targetCollection: activeLoan,
                    targetCollectionStr: activeLoan > 0 ? formatPricePhp(activeLoan) : '-',
                    amountRelease: cc.amountRelease,
                    amountReleaseStr: cc.amountRelease > 0 ? formatPricePhp(cc.amountRelease) : '-',
                    loanBalance: cc.loanBalance,
                    loanBalanceStr: cc.loanBalance > 0 ? formatPricePhp(cc.loanBalance) : '-',
                    paymentCollection: cc.paymentCollection ? cc.paymentCollection : 0,
                    paymentCollectionStr: cc.paymentCollection ? formatPricePhp(cc.paymentCollection) : '-',
                    occurence: cc.group.occurence,
                    currentReleaseAmount: cc.currentReleaseAmount ? cc.currentReleaseAmount : 0,
                    currentReleaseAmountStr: cc.currentReleaseAmount ? formatPricePhp(cc.currentReleaseAmount) : '-',
                    fullPayment: cc.fullPaymentAmount ? cc.fullPaymentAmount : 0,
                    fullPaymentStr: cc.fullPaymentAmount > 0 ? formatPricePhp(cc.fullPaymentAmount) : '-',
                    remarks: remarks,
                    pastDue: cc.pastDue ? cc.pastDue : 0,
                    pastDueStr: cc.pastDue ? formatPricePhp(cc.pastDue) : '-',
                    clientStatus: cc.client.status ? cc.client.status : '-',
                    delinquent: cc.client.delinquent,
                    fullPaymentDate: cc.fullPaymentDate ? cc.fullPaymentDate : null,
                    history: cc.history,
                    advanceDays: cc.advanceDays ? cc.advanceDays : 0,
                    status: cc.status,
                    loanTerms: cc.loanTerms,
                    startDate: cc.startDate,
                    endDate: cc.endDate,
                    reverted: cc.reverted ? cc.reverted : false,
                    pnNumber: cc.pnNumber,
                    guarantorFirstName: cc.guarantorFirstName,
                    guarantorMiddleName: cc.guarantorMiddleName,
                    guarantorLastName: cc.guarantorLastName,
                    loanRelease: cc.loanRelease,
                    maturedPD: cc.maturedPD ? cc.maturedPD : false,
                    maturedPDPrevTransaction: cc.maturedPD,
                    advance: cc.advance ? cc.advance : false,
                    csf: safeNumber(cc.csf),
                    csfStr: safeNumber(cc.csf) > 0 ? formatPricePhp(cc.csf) : '-',
                    csfCollection: safeNumber(cc?.csfCollectionQr) > 0 ? safeNumber(cc.csfCollectionQr) : 0,
                    csfCollectionStr: safeNumber(cc?.csfCollectionQr) > 0 ? formatPricePhp(cc?.csfCollectionQr) : '-',
                    csfWithdrawal: 0,
                    csfWithdrawalStr: '-',
                    csfReturnAmt: 0,
                    csfReturnAmtStr: '-',
                    _dirty: true,
                    editHistory: cc.editHistory ? cc.editHistory : [],
                    qrSourced: cc.qrSourced || false,
                    qrReferenceCode: cc.qrReferenceCode || null,
                    qrEntryId: cc.qrEntryId || null,
                    paymentCollectionQr: safeNumber(cc?.paymentCollectionQr) > 0 ? safeNumber(cc?.paymentCollectionQr) : 0,
                }

                if (collection.qrSourced && collection.noOfPayments == collection.loanTerms) {
                    collection.fullPayment = collection?.loanRelease;
                    collection.fullPaymentStr = collection.fullPayment > 0 ? formatPricePhp(collection.fullPayment) : '-';
                    collection.loanBalance = 0;
                    collection.loanBalanceStr = 0;
                    collection.amountRelease = 0;
                    collection.amountReleaseStr = 0;
                }

                delete cc._id;
                if (cc.current.length > 0) {
                    const current = cc.current.find(cur => cur.transferId == null);
                    if (current) {
                        collection.targetCollection = current.targetCollection;
                        collection.targetCollectionStr = collection.targetCollection > 0 ? formatPricePhp(collection.targetCollection) : '-';
                        collection.excess = current.excess;
                        collection.excessStr = collection.excess > 0 ? formatPricePhp(collection.excess) : '-';
                        collection.paymentCollection = current.paymentCollection;
                        collection.paymentCollectionStr = collection.paymentCollection > 0 ? formatPricePhp(collection.paymentCollection) : '-';
                        collection.mispayment = resolveMispayment(current);
                        collection.mispaymentStr = collection.mispayment ? 'Yes' : 'No';
                        collection.remarks = current.remarks;
                        collection.delinquent = current.delinquent ? current.delinquent : false;
                        collection._id = current._id;
                        collection.prevData = current.prevData;
                        collection.pastDue = current.pastDue ? current.pastDue > 0 ? current.pastDue : collection.pastDue : collection.pastDue > 0 ? collection.pastDue: 0;
                        collection.pastDueStr = collection.pastDue > 0 ? formatPricePhp(collection.pastDue) : '-';
                        collection.mcbuCol = current.mcbuCol;
                        collection.mcbuColStr = current.mcbuCol > 0 ? formatPricePhp(current.mcbuCol) : '-';
                        collection.mcbuWithdrawal = current.mcbuWithdrawal;
                        collection.mcbuWithdrawalStr = current.mcbuWithdrawal > 0 ? formatPricePhp(current.mcbuWithdrawal) : '-';
                        collection.mcbuReturnAmt = current.mcbuReturnAmt;
                        collection.mcbuReturnAmtStr = current.mcbuReturnAmt > 0 ? formatPricePhp(current.mcbuReturnAmt) : '-';
                        collection.mcbuInterest = current.mcbuInterest ? cc.mcbuInterest : 0,
                        collection.mcbuInterestStr = current.mcbuInterest > 0 ? formatPricePhp(current.mcbuInterest) : '-',
                        collection.advanceDays = current.advanceDays ? current.advanceDays : 0;
                        collection.draft = current.draft;
                        collection.dcmc = current.dcmc;
                        restoreRemarkFlags(collection, current);
                        collection.excused = current.excused ? current.excused : false;
                        collection.latePayment = current.latePayment ? current.latePayment : false;
                        collection._dirty = !!current.draft;
                        // already submitted (draft === false), not a pre-save/QR row: only re-sent if edited
                        collection._persistedRow = current.draft === false && !current.origin && !collection.qrSourced;
                        // submitted today (QR-sourced rows included): only the MCBU interest may be saved on it later, see interestOnlyRows
                        collection._submittedRow = current.draft === false && !current.origin;
                        // a cashCollections row exists today and is submitted (not a draft / pre-save placeholder): MCBU interest may be calculated
                        collection._hasSubmittedCc = current.draft === false;
                        // loans.reverted is only a pending revert until today's collection is resubmitted (non-draft)
                        // only a SUBMITTED row (draft === false) ends the pending revert; a reverted row comes back as a pre-save row with draft null
                        if (current.draft === false) collection.reverted = false;
                        collection.csfCollection = current.csfCollection;
                        collection.csfCollectionStr = current.csfCollection > 0 ? formatPricePhp(current.csfCollection) : '-';
                        collection.csfWithdrawal = current.csfWithdrawal;
                        collection.csfWithdrawalStr = current.csfWithdrawal > 0 ? formatPricePhp(current.csfWithdrawal) : '-';
                        collection.csfReturnAmt = current.csfReturnAmt;
                        collection.csfReturnAmtStr = current.csfReturnAmt > 0 ? formatPricePhp(current.csfReturnAmt) : '-';
                        collection.csfIn = current.csfIn;
                        collection.csfInStr = current.csfIn > 0 ? formatPricePhp(current.csfIn) : '-';

                        if (current?.origin && !current.draft) {
                            collection.origin = current.origin;
                            if (collection.origin === 'pre-save') {
                                // pre-save rows are always editable — mark dirty so they're included on save
                                collection._dirty = true;
                            } else if (collection.origin === 'automation-ar-loan' || collection.origin === 'automation-trf') {
                                // system-seeded rows (loan released today / transfer) must not lock the rest of the group
                            } else {
                                setEditMode(false);
                            }
                        } else if (current.draft) {
                            collection.origin = current.origin ?? null; // keeps 'offline' across draft re-saves
                            collection.closeRemarks = current.closeRemarks;
                            collection.error = current.error;
                            collection.mcbu = current.mcbu;
                            collection.mcbuStr = current.mcbu > 0 ? formatPricePhp(current.mcbu) : '-',
                            collection.loanBalance = current.loanBalance;
                            collection.loanBalanceStr = formatPricePhp(current.loanBalance);
                            collection.noOfPayments = (collection.status === "active" || (collection.status === "completed" && collection.fullPaymentDate === currentDate)) ? current.noOfPayments : 0;
                            collection.noOfPaymentStr = (collection.status === "active" || (collection.status === "completed" && collection.fullPaymentDate === currentDate)) ? current.noOfPayments + ' / ' + cc.loanTerms : '-';
                            collection.total = current.total;
                            collection.fullPayment = current.fullPayment;
                            collection.fullPaymentStr = formatPricePhp(current.fullPayment);
                            collection.fullPaymentDate = current.fullPaymentDate;
                            collection.history = current.history;
                            collection.amountRelease = current.amountRelease;
                            collection.amountReleaseStr = formatPricePhp(current.amountRelease);
                            collection.csf = current.csf;
                            collection.csfStr = formatPricePhp(current.csf);
                            setEditMode(true);
                        } else if (current.status === 'tomorrow') {
                            // Release-today seed row (origin null, draft false): not collectable today,
                            // so it must not lock the rest of the group.
                            collection.origin = current.origin ?? null;
                        } else {
                            setEditMode(false);
                        }
                    }
                }

                if (cc.currentRelease.length > 0) {
                    collection.currentReleaseAmount = cc.currentRelease[0].currentReleaseAmount;
                    collection.currentReleaseAmountStr = cc.currentRelease[0].currentReleaseAmount ? formatPricePhp(cc.currentRelease[0].currentReleaseAmount) : '-';
                }

                if (cc.fullPayment.length > 0) {
                    collection.fullPayment = cc.fullPayment[0].fullPaymentAmount;
                    collection.fullPaymentStr = cc.fullPayment[0].fullPaymentAmount ? formatPricePhp(cc.fullPayment[0].fullPaymentAmount) : '-';
                }

                if (cc.loanBalance <= 0  && cc.status !== 'completed' && !cc.qrPrevData) {
                    if (cc.fullPaymentDate === currentDate) {
                        collection.paymentCollection = cc.history ? cc.history?.collection : 0;
                        collection.paymentCollectionStr = formatPricePhp(collection.paymentCollection);
                    }

                    // collection.notCalculate = true;
                    collection.remarks = cc.history ? cc.history?.remarks : '-';
                }

                if (cc?.transfer && cc?.transferDate === currentDate) {
                    collection.fullPayment = 0;
                    collection.fullPaymentStr = '-';
                    collection.transfer = true;
                    transferStr = 'TCR';
                }

                if (!collection.prevData) {
                    collection.prevData = {
                        amountRelease: collection.amountRelease,
                        paymentCollection: collection.paymentCollection,
                        excess: collection.excess !== '-' ? collection.excess : 0,
                        loanBalance: collection.loanBalance,
                        activeLoan: collection.activeLoan,
                        noOfPayments: collection.noOfPayments,
                        total: collection.total,
                        pastDue: collection.pastDue,
                        mcbu: collection.mcbu,
                        advanceDays: collection.advanceDays,
                        mcbuCol: collection.mcbuCol,
                        csf: collection.csf,
                        csfCollection: collection.csfCollection
                    };
                }

                if (cc.qrPrevData) {
                    collection.prevData = { ...cc.qrPrevData };
                }
            } else {
                return;
            }

            collection.transferStr = transferStr;
        }

        if (!date && cc?.pastDue) {
            // if pastDue === loanBalance then make target collection 0
            if (collection.pastDue === collection.loanBalance && collection.loanBalance > 0) {
                collection.targetCollection = 0;
                collection.activeLoan = 0;
            }
        }

        collection.groupDay = collection.group.day;
        collection.mcbuWithdrawFlag = false;
        collection.offsetTransFlag = false;
        collection.mcbuInterestFlag = false;

        if (!date || currentDate === date) {
            if (selectedGroup && selectedGroup.day !== dayName) {
                collection.otherDay = true;
            }
        } else {
            collection.otherDay = false;
        }

        collection.hasMcbuWithdrawal = false;
        collection.hasCsfWithdrawal = false;
        if (cc.mcbuWithdrawalList.length > 0) {
            const mcbuWithdrawal = cc.mcbuWithdrawalList[cc.mcbuWithdrawalList.length - 1];
            if (mcbuWithdrawal) {
                if (mcbuWithdrawal.group_leader && mcbuWithdrawal.csf_withdrawal_amount > 0) {
                    collection.hasCsfWithdrawal = true;
                    collection.csfWithdrawalIsPending = mcbuWithdrawal.status == 'pending' ? true : false;
                    collection.csfWithdrawalId = mcbuWithdrawal._id;
                    if (mcbuWithdrawal?.status == 'pending') {
                        collection.csfWithdrawal = mcbuWithdrawal.csf_withdrawal_amount || 0;
                        collection.csfWithdrawalStr = collection.csfWithdrawal > 0 ? formatPricePhp(collection.csfWithdrawal) : '-';
                    }
                }

                if (mcbuWithdrawal.mcbu_withdrawal_amount > 0) {
                    collection.hasMcbuWithdrawal = true;
                    collection.mcbuWithdrawalIsPending = mcbuWithdrawal.status == 'pending' ? true : false;
                    collection.mcbuWithdrawalId = mcbuWithdrawal._id;
                    // a saved draft already carries its own withdrawal: never let the pending request overwrite it on re-open
                    if (mcbuWithdrawal?.status == 'pending' && !(collection.draft && collection.mcbuWithdrawal > 0)) {
                        collection.mcbuWithdrawal = mcbuWithdrawal.mcbu_withdrawal_amount || 0;
                        collection.mcbuWithdrawalStr = collection.mcbuWithdrawal > 0 ? formatPricePhp(collection.mcbuWithdrawal) : '-';
                    }
                }
            }
        }

        if (collection.status === 'completed') {
            collection.noOfPayments = collection.loanTerms;
            collection.noOfPaymentStr = `${collection.loanTerms} / ${collection.loanTerms}`;
            if (collection.fullPaymentDate == currentDate) {
                collection.fullPayment = collection?.loanRelease;
                collection.fullPaymentStr = collection.fullPayment > 0 ? formatPricePhp(collection.fullPayment) : '-';
            }
        }

        collection.hasMcbuInterest = safeNumber(cc.mcbuInterest) > 0 ? true : false;
        collection.bmRevertCount = cc.bmRevertCount ? cc.bmRevertCount : 0;

        collection.selected = false;
        if (collection._persistedRow) collection._baseSig = rowEditSig(collection);
        if (collection._submittedRow) collection._submittedSig = rowEditSig(collection);
        cashCollection.push(collection);
    });

    // Pending loans only appear in LOR if:
    //  - brand-new client (loanCycle 1), or
    //  - the previous loan is already closed (and merged by branch 3)
    // Advance loans (applied while old loan was live) keep their existing branch-1 behavior.
    const canShowPendingLoan = (loan) => {
        if (loan.status !== 'pending') return true;
        if (loan.advanceTransaction) return true;
        if (Number(loan.loanCycle) <= 1) return true;
        const predecessor = (loan.prevLoans || []).find(
            l => l && Number(l.loanCycle) === Number(loan.loanCycle) - 1
        );
        return predecessor?.status === 'closed';
    };

    response.data.tomorrowPending.map(loan => {
        // A loan releasing after the viewed date is not part of this LOR yet; it appears (merged) on its release day
        const isFutureRelease = loan.dateOfRelease
            && moment(loan.dateOfRelease).isAfter(moment(currentDate), 'day');
        if (isFutureRelease || !canShowPendingLoan(loan)) {
            if (loan.loanCycle > 1 && !loan.prevLoanId) {
                console.warn('Hidden pending loan with no prevLoanId (unlinked reloan):', loan._id, loan.slotNo);
            }
            return;
        }
        const currentLoan = cashCollection.find(l => l.slotNo === loan.slotNo && l.clientId === loan.clientId);
        const dateOfRelease = loan?.dateOfRelease ? loan?.dateOfRelease : null;
        let diff = 0;
        if (dateOfRelease) {
            diff = moment(currentDate).diff(dateOfRelease);
        }

        if (currentLoan && currentLoan.status !== 'pending' && (loan?.loanFor == 'today' || (loan?.loanFor == 'tomorrow' && diff >= 0))) {
            const index = cashCollection.indexOf(currentLoan);

            // New loan released today: active row that is only the auto-draft "release" row
            const isReleaseTodayDraft = currentLoan.status === 'active'
                && currentLoan.loanId === loan._id
                && dateOfRelease === currentDate
                && !currentLoan.fullPaymentDate
                && safeNumber(currentLoan.noOfPayments) === 0
                && safeNumber(currentLoan.paymentCollection) === 0;

            if (isReleaseTodayDraft) {
                cashCollection[index] = {
                    ...cashCollection[index],
                    status: 'tomorrow',
                    tomorrow: true,
                    pending: false,
                    draft: false,
                    _dirty: false,
                    amountRelease: 0, amountReleaseStr: '-',
                    loanBalance: 0, loanBalanceStr: '-',
                    currentReleaseAmount: loan.amountRelease,
                    currentReleaseAmountStr: loan.amountRelease ? formatPricePhp(loan.amountRelease) : '-',
                    noOfPayments: '-', noOfPaymentStr: '-',
                    mispayment: false, mispaymentStr: '-', noMispaymentStr: '-',
                    targetCollection: 0, targetCollectionStr: '-',
                    paymentCollection: 0, paymentCollectionStr: '-',
                    mcbuCol: 0, mcbuColStr: '-',
                    csfCollection: 0, csfCollectionStr: '-',
                    remarks: '-',
                    admissionCollection: loan.admissionCollection,
                    lrfCollection: loan.lrfCollection,
                    cbhbCollection: loan.cbhbCollection,
                    addHospitalization: loan.addHospitalization,
                    otherPassbookCollection: loan.otherPassbookCollection,
                    otherPictureCollection: loan.otherPictureCollection,
                    otherIncome: loan.otherPassbookCollection + loan.otherPictureCollection,
                    csf: loan.csf,
                    csfStr: loan.csf > 0 ? formatPricePhp(loan.csf) : '-',
                };
            } else if ((currentLoan.fullPaymentDate === currentDate)) { // fullpayment with pending/tomorrow
                // The payoff figures live on today's cash-collection row. loan.history is a
                // snapshot that some write paths (QR merge / pre-save) never refresh, so
                // prefer the row and fall back to history only when no row exists.
                const payoffRow = (currentLoan.current || []).find(cur => cur && cur.transfer !== true) || null;
                const payoffExcess = payoffRow ? safeNumber(payoffRow.excess) : safeNumber(currentLoan.history?.excess);
                const payoffCollection = payoffRow ? safeNumber(payoffRow.paymentCollection) : safeNumber(currentLoan.history?.collection);
                const hasPayoffSource = !!(payoffRow || currentLoan.history);

                cashCollection[index] = {
                    ...cashCollection[index],
                    client: currentLoan.client,
                    coMaker: normalizeCoMaker(loan.coMaker),
                    slotNo: loan.slotNo,
                    loanId: loan._id,
                    prevLoanId: loan.prevLoanId,
                    groupId: loan.groupId,
                    branchId: loan.branchId,
                    loId: loan.loId,
                    clientId: loan.clientId,
                    fullName: UppercaseFirstLetter(`${loan.client.lastName}, ${loan.client.firstName} ${loan.client.middleName ? loan.client.middleName : ''}`),
                    loanCycle: loan.loanCycle,
                    amountRelease: 0, 
                    amountReleaseStr: 0, 
                    loanBalance: 0,
                    loanBalanceStr: 0,
                    targetCollection: currentLoan.history?.activeLoan ? currentLoan.history.activeLoan : 0,
                    targetCollectionStr: currentLoan.history?.activeLoan ? formatPricePhp(currentLoan.history.activeLoan) : '-',
                    mispayment: currentLoan.mispayment,
                    mispaymentStr: currentLoan.mispayment ? 'Yes' : 'No',
                    noMispayment: currentLoan.noMispayment,
                    noMispaymentStr: currentLoan.noMispayment > 0 ? currentLoan.noMispayment + ' / ' + currentLoan.loanTerms : '-',
                    currentReleaseAmount: loan.amountRelease,
                    currentReleaseAmountStr: loan.amountRelease ? formatPricePhp(loan.amountRelease) : 0,
                    noOfPayments: '-',
                    noOfPaymentStr: (currentLoan.noOfPayments !== '-' && currentLoan.status !== 'totals') ? currentLoan.noOfPayments + ' / ' + currentLoan.loanTerms : '-',
                    mcbu: loan.mcbu,
                    mcbuStr: loan.mcbu > 0 ? formatPricePhp(loan.mcbu) : '-',
                    mcbuCol: currentLoan.mcbuCol,
                    mcbuColStr: currentLoan.mcbuCol > 0 ? formatPricePhp(currentLoan.mcbuCol) : '-',
                    mcbuWithdrawal: currentLoan.mcbuWithdrawal,
                    mcbuWithdrawalStr: currentLoan.mcbuWithdrawal > 0 ? formatPricePhp(currentLoan.mcbuWithdrawal) : '-',
                    mcbuReturnAmt: currentLoan.mcbuReturnAmt,
                    mcbuReturnAmtStr: currentLoan.mcbuReturnAmt > 0 ? formatPricePhp(currentLoan.mcbuReturnAmt) : '-',
                    mcbuInterest: loan.mcbuInterest,
                    mcbuInterestStr: loan.mcbuInterest > 0 ? formatPricePhp(loan.mcbuInterest) : '-',
                    excess: payoffExcess,
                    excessStr: payoffExcess > 0 ? formatPricePhp(payoffExcess) : '-',
                    paymentCollection: payoffCollection,
                    paymentCollectionStr: payoffCollection > 0 ? formatPricePhp(payoffCollection) : '-',
                    remarks: currentLoan.history?.remarks,
                    fullPayment: currentLoan.fullPayment,
                    fullPaymentStr: currentLoan.fullPayment ? currentLoan.fullPaymentStr : 0,
                    pastDue: currentLoan.pastDue ? currentLoan.pastDue : 0,
                    pastDueStr: currentLoan.pastDue ? formatPricePhp(currentLoan.pastDue) : '-',
                    clientStatus: currentLoan.clientStatus,
                    delinquent: currentLoan.delinquent,
                    advanceDays: currentLoan.advanceDays,
                    status: loan.status === "active" ? "tomorrow" : loan.status,
                    pending: loan.status === 'pending' ? true : false,
                    tomorrow: loan.status === 'active' ? true : false,
                    loanTerms: loan.loanTerms,
                    reverted: currentLoan.reverted,
                    history: currentLoan.history,
                    selected: false,
                    advanceTransaction: currentLoan?.advanceTransaction ? currentLoan.advanceTransaction : false,
                    dateOfRelease: dateOfRelease,
                     admissionCollection: loan.admissionCollection,
                    lrfCollection: loan.lrfCollection,
                    cbhbCollection: loan.cbhbCollection,
                    addHospitalization: loan.addHospitalization,
                    otherPassbookCollection: loan.otherPassbookCollection,
                    otherPictureCollection: loan.otherPictureCollection,
                    otherIncome: loan.otherPassbookCollection + loan.otherPictureCollection,
                    csf: loan.csf,
                    csfStr: loan.csf > 0 ? formatPricePhp(loan.csf) : '-',
                    csfCollection: safeNumber(currentLoan.csfCollection),
                    csfCollectionStr: safeNumber(currentLoan.csfCollection) > 0 ? formatPricePhp(safeNumber(currentLoan.csfCollection)) : '-',
                    csfWithdrawal: safeNumber(currentLoan.csfWithdrawal),
                    csfWithdrawalStr: safeNumber(currentLoan.csfWithdrawal) > 0 ? formatPricePhp(safeNumber(currentLoan.csfWithdrawal)) : '-',
                    csfReturnAmt: safeNumber(currentLoan.csfReturnAmt),
                    csfReturnAmtStr: safeNumber(currentLoan.csfReturnAmt) > 0 ? formatPricePhp(safeNumber(currentLoan.csfReturnAmt)) : '-',
                    editHistory: loan.editHistory ? loan.editHistory : [],
                };

                if (currentLoan?.current?.length > 0 && currentLoan.current[0] !== null) {
                    cashCollection[index]._id = currentLoan.current[0]._id;
                    cashCollection[index]._hasSubmittedCc = cashCollection[index].status === 'tomorrow';   // release row with a cash collection today
                    cashCollection[index].prevData = currentLoan.current[0].prevData;
                    cashCollection[index].mcbuInterest = currentLoan.current[0].mcbuInterest;
                    cashCollection[index].mcbuInterestStr = currentLoan.current[0].mcbuInterest > 0 ? formatPricePhp(currentLoan.current[0].mcbuInterest) : '-';
                } else if (loan?.current?.length > 0 && loan.current[0] !== null) {
                    cashCollection[index]._id = loan.current[0]._id;
                    cashCollection[index]._hasSubmittedCc = cashCollection[index].status === 'tomorrow';   // release row with a cash collection today
                    cashCollection[index].prevData = loan.current[0].prevData;
                    cashCollection[index].mcbuCol = loan.current[0].mcbuCol;
                    cashCollection[index].mcbuColStr = loan.current[0].mcbuCol > 0 ? formatPricePhp(loan.current[0].mcbuCol) : '-';
                    cashCollection[index].mcbuInterest = loan.current[0].mcbuInterest;
                    cashCollection[index].mcbuInterestStr = loan.current[0].mcbuInterest > 0 ? formatPricePhp(loan.current[0].mcbuInterest) : '-';
                    cashCollection[index].targetCollection = loan.current[0].history?.activeLoan ? loan.current[0].history.activeLoan : 0;
                    cashCollection[index].targetCollectionStr = loan.current[0].history?.activeLoan ? formatPricePhp(loan.current[0].history.activeLoan) : '-';
                    cashCollection[index].excess = loan.current[0].history?.excess ? loan.current[0].history?.excess : 0;
                    cashCollection[index].excessStr = loan.current[0].history?.excess ? formatPricePhp(loan.current[0].history?.excess) : '-';
                    cashCollection[index].paymentCollection = loan.current[0].history?.collection ? loan.current[0].history?.collection : 0;
                    cashCollection[index].paymentCollectionStr = loan.current[0].history?.collection ? formatPricePhp(loan.current[0].history?.collection) : '-';
                    cashCollection[index].remarks = loan.current[0].history?.remarks;
                    cashCollection[index].csfCollection = loan.current[0].csfCollection;
                    cashCollection[index].csfCollectionStr = loan.current[0].csfCollection > 0 ? formatPricePhp(loan.current[0].csfCollection) : '-';
                }
            } else if (currentLoan.status == 'completed' && !currentLoan?.advance  && (loan?.loanFor == 'today' || (loan?.loanFor == 'tomorrow' && diff >= 0))) {
                cashCollection[index] = {
                    ...cashCollection[index],
                    client: currentLoan.client,
                    coMaker: normalizeCoMaker(loan.coMaker),
                    slotNo: loan.slotNo,
                    loanId: loan._id,
                    prevLoanId: loan.prevLoanId,
                    groupId: loan.groupId,
                    loId: loan.loId,
                    branchId: loan.branchId,
                    clientId: loan.clientId,
                    fullName: UppercaseFirstLetter(`${loan.client.lastName}, ${loan.client.firstName} ${loan.client.middleName ? loan.client.middleName : ''}`),
                    loanCycle: loan.loanCycle,
                    amountReleaseStr: '-',
                    loanBalanceStr: '-',
                    mispayment: false,
                    mispaymentStr: '-',
                    noMispaymentStr: '-',
                    currentReleaseAmount: loan.amountRelease,
                    currentReleaseAmountStr: loan.amountRelease ? formatPricePhp(loan.amountRelease) : '-',
                    noOfPayments: '-',
                    mcbu: loan.mcbu,
                    mcbuStr: loan.mcbu > 0 ? formatPricePhp(loan.mcbu) : '-',
                    mcbuCol: loan.mcbuCol,
                    mcbuColStr: loan.mcbuCol > 0 ? formatPricePhp(loan.mcbuCol) : '-',
                    mcbuWithdrawal: loan.mcbuWithdrawal,
                    mcbuWithdrawalStr: loan.mcbuWithdrawal > 0 ? formatPricePhp(loan.mcbuWithdrawal) : '-',
                    mcbuReturnAmt: loan.mcbuReturnAmt,
                    mcbuReturnAmtStr: loan.mcbuReturnAmt > 0 ? formatPricePhp(loan.mcbuReturnAmt) : '-',
                    mcbuInterest: loan.mcbuInterest,
                    mcbuInterestStr: loan.mcbuInterest > 0 ? formatPricePhp(loan.mcbuInterest) : '-',
                    targetCollectionStr: '-',
                    excessStr: '-',
                    paymentCollectionStr: currentLoan.prevData ? formatPricePhp(currentLoan.prevData.paymentCollection) : '-',
                    remarks: '-',
                    fullPaymentStr: '-',
                    status: loan.status === 'active' ? 'tomorrow' : 'pending',
                    loanTerms: loan.loanTerms,
                    pending: loan.status === 'pending' ? true : false,
                    tomorrow: loan.status === 'active' ? true : false,
                    reverted: currentLoan.reverted,
                    history: currentLoan.history,
                    selected: false,
                    advanceTransaction: currentLoan?.advanceTransaction ? currentLoan.advanceTransaction : false,
                    dateOfRelease: dateOfRelease,
                    admissionCollection: loan.admissionCollection,
                    lrfCollection: loan.lrfCollection,
                    cbhbCollection: loan.cbhbCollection,
                    addHospitalization: loan.addHospitalization,
                    otherPassbookCollection: loan.otherPassbookCollection,
                    otherPictureCollection: loan.otherPictureCollection,
                    otherIncome: loan.otherPassbookCollection + loan.otherPictureCollection,
                    csf: loan.csf,
                    csfStr: loan.csf > 0 ? formatPricePhp(loan.csf) : '-',
                    csfCollection: safeNumber(currentLoan.csfCollection),
                    csfCollectionStr: safeNumber(currentLoan.csfCollection) > 0 ? formatPricePhp(safeNumber(currentLoan.csfCollection)) : '-',
                    csfWithdrawal: safeNumber(currentLoan.csfWithdrawal),
                    csfWithdrawalStr: safeNumber(currentLoan.csfWithdrawal) > 0 ? formatPricePhp(safeNumber(currentLoan.csfWithdrawal)) : '-',
                    csfReturnAmt: safeNumber(currentLoan.csfReturnAmt),
                    csfReturnAmtStr: safeNumber(currentLoan.csfReturnAmt) > 0 ? formatPricePhp(safeNumber(currentLoan.csfReturnAmt)) : '-',
                    csfIn: safeNumber(currentLoan.csfIn),
                    csfInStr: safeNumber(currentLoan.csfIn) > 0 ? formatPricePhp(safeNumber(currentLoan.csfIn)) : '-',
                    editHistory: loan.editHistory ? loan.editHistory : [],
                };

                if (currentLoan.current.length > 0 && currentLoan.current[0] !== null) {
                    cashCollection[index]._id = currentLoan.current[0]._id;
                    cashCollection[index]._hasSubmittedCc = cashCollection[index].status === 'tomorrow';   // release row with a cash collection today
                    cashCollection[index].prevData = currentLoan.current[0].prevData;
                    cashCollection[index].mcbuInterest = currentLoan.current[0].mcbuInterest;
                    cashCollection[index].mcbuInterestStr = currentLoan.current[0].mcbuInterest > 0 ? formatPricePhp(currentLoan.current[0].mcbuInterest) : '-';
                } else if (loan.current.length > 0 && loan.current[0] !== null) {
                    cashCollection[index]._id = loan.current[0]._id;
                    cashCollection[index]._hasSubmittedCc = cashCollection[index].status === 'tomorrow';   // release row with a cash collection today
                    cashCollection[index].prevData = loan.current[0].prevData;
                    cashCollection[index].mcbuCol = loan.current[0].mcbuCol;
                    cashCollection[index].mcbuColStr = loan.current[0].mcbuCol > 0 ? formatPricePhp(loan.current[0].mcbuCol) : '-';
                    cashCollection[index].mcbuInterest = loan.current[0].mcbuInterest;
                    cashCollection[index].mcbuInterestStr = loan.current[0].mcbuInterest > 0 ? formatPricePhp(loan.current[0].mcbuInterest) : '-';
                    cashCollection[index].targetCollection = loan.current[0].history?.activeLoan ? loan.current[0].history.activeLoan : 0;
                    cashCollection[index].targetCollectionStr = loan.current[0].history?.activeLoan ? formatPricePhp(loan.current[0].history.activeLoan) : '-';
                    cashCollection[index].excess = loan.current[0].history?.excess ? loan.current[0].history?.excess : 0;
                    cashCollection[index].excessStr = loan.current[0].history?.excess ? formatPricePhp(loan.current[0].history?.excess) : '-';
                    cashCollection[index].paymentCollection = loan.current[0].history?.collection ? loan.current[0].history?.collection : 0;
                    cashCollection[index].paymentCollectionStr = loan.current[0].history?.collection ? formatPricePhp(loan.current[0].history?.collection) : '-';
                    cashCollection[index].remarks = loan.current[0].history?.remarks;
                    cashCollection[index].csfCollection = loan.current[0].csfCollection;
                    cashCollection[index].csfCollectionStr = loan.current[0].csfCollection > 0 ? formatPricePhp(loan.current[0].csfCollection) : '-';
                    cashCollection[index].csfIn = loan.current[0].csfIn;
                    cashCollection[index].csfInStr = loan.current[0].csfIn > 0 ? formatPricePhp(loan.current[0].csfIn) : '-';
                }
            } else if (currentLoan.status === 'closed' && currentLoan?.advance
                    && (loan.advanceTransaction || currentLoan.loanId === loan._id)
                    && (loan?.loanFor == 'today' || (loan?.loanFor == 'tomorrow' && currentDate == loan.dateOfRelease))) {

                // Payoff figures live on today's cash-collection row; history is only a fallback.
                const payoffRow = (currentLoan.current || []).find(cur => cur && cur.transfer !== true) || null;
                const payoffTarget = payoffRow ? safeNumber(payoffRow.targetCollection) : safeNumber(currentLoan.history?.activeLoan);
                const payoffExcess = payoffRow ? safeNumber(payoffRow.excess) : safeNumber(currentLoan.history?.excess);
                const payoffCollection = payoffRow ? safeNumber(payoffRow.paymentCollection) : safeNumber(currentLoan.history?.collection);
                const payoffMcbuCol = payoffRow ? safeNumber(payoffRow.mcbuCol) : safeNumber(currentLoan.mcbuCol);

                cashCollection[index] = {
                    ...cashCollection[index],
                    client: currentLoan.client,
                    coMaker: normalizeCoMaker(loan.coMaker),
                    slotNo: loan.slotNo,
                    loanId: loan._id,
                    prevLoanId: loan.prevLoanId,
                    groupId: loan.groupId,
                    loId: loan.loId,
                    branchId: loan.branchId,
                    clientId: loan.clientId,
                    fullName: UppercaseFirstLetter(`${loan.client.lastName}, ${loan.client.firstName} ${loan.client.middleName ? loan.client.middleName : ''}`),
                    loanCycle: loan.loanCycle,
                    amountReleaseStr: '-',
                    loanBalanceStr: '-',
                    mispayment: false,
                    mispaymentStr: '-',
                    noMispaymentStr: '-',
                    currentReleaseAmount: loan.amountRelease,
                    currentReleaseAmountStr: loan.amountRelease ? formatPricePhp(loan.amountRelease) : '-',
                    noOfPayments: currentLoan.noOfPayments,
                    noOfPaymentStr: currentLoan.noOfPayments + " / " + currentLoan.loanTerms,
                    mcbu: loan.mcbu,
                    mcbuStr: loan.mcbu > 0 ? formatPricePhp(loan.mcbu) : '-',
                    mcbuCol: payoffMcbuCol,
                    mcbuColStr: payoffMcbuCol > 0 ? formatPricePhp(payoffMcbuCol) : '-',
                    mcbuWithdrawal: currentLoan.mcbuWithdrawal,
                    mcbuWithdrawalStr: formatPricePhp(currentLoan.mcbuWithdrawal),
                    mcbuReturnAmt: loan.mcbuReturnAmt,
                    mcbuReturnAmtStr: loan.mcbuReturnAmt > 0 ? formatPricePhp(loan.mcbuReturnAmt) : '-',
                    mcbuInterest: loan.mcbuInterest,
                    mcbuInterestStr: loan.mcbuInterest > 0 ? formatPricePhp(loan.mcbuInterest) : '-',
                    targetCollection: payoffTarget,
                    targetCollectionStr: payoffTarget > 0 ? formatPricePhp(payoffTarget) : '-',
                    excess: payoffExcess,
                    excessStr: payoffExcess > 0 ? formatPricePhp(payoffExcess) : '-',
                    paymentCollection: payoffCollection,
                    paymentCollectionStr: payoffCollection > 0 ? formatPricePhp(payoffCollection) : '-',
                    remarks: currentLoan.history?.remarks || currentLoan.remarks,
                    fullPaymentStr: '-',
                    status: loan.status === 'active' ? 'tomorrow' : 'pending',
                    loanTerms: loan.loanTerms,
                    pending: loan.status === 'pending' ? true : false,
                    tomorrow: loan.status === 'active' ? true : false,
                    reverted: currentLoan.reverted,
                    history: currentLoan.history,
                    selected: false,
                    advanceTransaction: currentLoan?.advanceTransaction ? currentLoan.advanceTransaction : false,
                    dateOfRelease: dateOfRelease,
                    admissionCollection: loan.admissionCollection,
                    lrfCollection: loan.lrfCollection,
                    cbhbCollection: loan.cbhbCollection,
                    addHospitalization: loan.addHospitalization,
                    otherPassbookCollection: loan.otherPassbookCollection,
                    otherPictureCollection: loan.otherPictureCollection,
                    otherIncome: loan.otherPassbookCollection + loan.otherPictureCollection,
                    csf: loan.csf,
                    csfStr: loan.csf > 0 ? formatPricePhp(loan.csf) : '-',
                    csfCollection: safeNumber(currentLoan.csfCollection),
                    csfCollectionStr: safeNumber(currentLoan.csfCollection) > 0 ? formatPricePhp(safeNumber(currentLoan.csfCollection)) : '-',
                    csfWithdrawal: safeNumber(currentLoan.csfWithdrawal),
                    csfWithdrawalStr: safeNumber(currentLoan.csfWithdrawal) > 0 ? formatPricePhp(safeNumber(currentLoan.csfWithdrawal)) : '-',
                    csfReturnAmt: safeNumber(currentLoan.csfReturnAmt),
                    csfReturnAmtStr: safeNumber(currentLoan.csfReturnAmt) > 0 ? formatPricePhp(safeNumber(currentLoan.csfReturnAmt)) : '-',
                    csfIn: safeNumber(currentLoan.csfIn),
                    csfInStr: safeNumber(currentLoan.csfIn) > 0 ? formatPricePhp(safeNumber(currentLoan.csfIn)) : '-',
                    editHistory: loan.editHistory ? loan.editHistory : [],
                };

                if (currentLoan.current.length > 0 && currentLoan.current[0] !== null) {
                    cashCollection[index]._id = currentLoan.current[0]._id;
                    cashCollection[index]._hasSubmittedCc = cashCollection[index].status === 'tomorrow';   // release row with a cash collection today
                    cashCollection[index].prevData = currentLoan.current[0].prevData;
                } else if (loan.current.length > 0 && loan.current[0] !== null) {
                    cashCollection[index]._id = loan.current[0]._id;
                    cashCollection[index]._hasSubmittedCc = cashCollection[index].status === 'tomorrow';   // release row with a cash collection today
                    cashCollection[index].prevData = loan.current[0].prevData;
                }
            }

            cashCollection[index] = {...cashCollection[index], loanFor: loan?.loanFor, dateOfRelease: loan?.dateOfRelease};
        } else if (loan && (currentLoan == null || currentLoan?.status !== 'active')) {
            const prevLoan = loan.prevLoanId
                ? (loan.prevLoans.find(l => l?._id === loan.prevLoanId) ?? null)
                : null;
            const clientObj = loan.client ? loan.client : null;
            if (clientObj) {
                let pendingTomorrow = {
                    _id: loan._id,
                    client: loan.client,
                    coMaker: normalizeCoMaker(loan.coMaker),
                    slotNo: loan.slotNo,
                    loanId: loan._id,
                    group: loan.group,
                    groupId: loan.groupId,
                    branchId: loan.branchId,
                    clientId: loan.clientId,
                    loId: loan.loId,
                    fullName: UppercaseFirstLetter(`${loan.client.lastName}, ${loan.client.firstName} ${loan.client.middleName ? loan.client.middleName : ''}`),
                    loanCycle: loan.loanCycle,
                    amountReleaseStr: '-',
                    loanBalanceStr: '-',
                    targetCollectionStr: '-',
                    mispayment: false,
                    mispaymentStr: '-',
                    noMispaymentStr: '-',
                    currentReleaseAmount: loan.amountRelease,
                    currentReleaseAmountStr: loan.amountRelease ? formatPricePhp(loan.amountRelease) : '-',
                    noOfPayments: '-',
                    noOfPaymentStr: '-',
                    mcbu: loan.mcbu,
                    mcbuStr: loan.mcbu > 0 ? formatPricePhp(loan.mcbu) : '-',
                    mcbuCol: loan.mcbuCollection,
                    mcbuColStr: loan.mcbuCollection > 0 ? formatPricePhp(loan.mcbuCollection) : '-',
                    mcbuWithdrawal: loan?.mcbuWithdrawal ? loan.mcbuWithdrawal : 0,
                    mcbuWithdrawalStr: loan?.mcbuWithdrawal > 0 ? formatPricePhp(loan.mcbuWithdrawal) : '-',
                    mcbuReturnAmt: prevLoan?.mcbuReturnAmt ? prevLoan?.mcbuReturnAmt : 0,
                    mcbuReturnAmtStr: prevLoan?.mcbuReturnAmt > 0 ? formatPricePhp(prevLoan?.mcbuReturnAmt) : '-',
                    mcbuInterest: loan.mcbuInterest,
                    mcbuInterestStr: loan.mcbuInterest > 0 ? formatPricePhp(loan.mcbuInterest) : '-',
                    hasMcbuInterest: (prevLoan && safeNumber(prevLoan?.mcbuInterest) > 0) ? true : false,
                    targetCollectionStr: '-',
                    excessStr: '-',
                    paymentCollectionStr: '-',
                    remarks: prevLoan ? prevLoan?.history?.remarks : '-',
                    pastDueStr: '-',
                    fullPaymentStr: '-',
                    status: loan.status === 'active' ? 'tomorrow' : 'pending',
                    loanTerms: loan.loanTerms,
                    selected: false,
                    loanFor: loan.loanFor ? loan.loanFor : 'today',
                    dateOfRelease: loan.dateOfRelease ? loan.dateOfRelease : null,
                    advanceTransaction: currentLoan?.advanceTransaction ? currentLoan.advanceTransaction : false,
                    prevLoanId: loan?.prevLoanId,
                    admissionCollection: loan.admissionCollection,
                    lrfCollection: loan.lrfCollection,
                    cbhbCollection: loan.cbhbCollection,
                    addHospitalization: loan.addHospitalization,
                    otherPassbookCollection: loan.otherPassbookCollection,
                    otherPictureCollection: loan.otherPictureCollection,
                    otherIncome: loan.otherPassbookCollection + loan.otherPictureCollection,
                    csf: loan.csf,
                    csfStr: loan.csf > 0 ? formatPricePhp(loan.csf) : '-',
                    csfCollection: 0,
                    csfCollectionStr: '-',
                    csfWithdrawal: 0,
                    csfWithdrawalStr: '-',
                    csfReturnAmt: 0,
                    csfReturnAmtStr: '-',
                    maturedPD: loan.maturedPD,
                    maturedPDPrevTransaction: loan.maturedPD,
                    editHistory: loan.editHistory ? loan.editHistory : [],
                };

                const current = loan.current.length > 0 ? loan.current[0] : null;
                if (current) {
                    pendingTomorrow.loanId = loan._id;
                    pendingTomorrow._id = current?._id ? current?._id : loan._id;
                    // release (tomorrow/reloaner) rows never carry `draft`; derive it from today's cc so the interest option can tell submitted from not-yet-submitted
                    pendingTomorrow._hasSubmittedCc = pendingTomorrow.status === 'tomorrow';   // a release row that already has today's cash collection (a pre-save row is the release row itself, its draft stays null)
                }

                if (prevLoan) {
                    if (loan?.transferred) {
                        pendingTomorrow.transferred = true;
                        pendingTomorrow.transferStr = 'TCG';
                    } else if (loan?.transfer) {
                        pendingTomorrow.transfer = true;
                        pendingTomorrow.transferStr = 'TCR';
                    } else {
                        // pendingTomorrow.prevLoanId = prevLoan._id;
                        pendingTomorrow.loanId = loan._id;
                    }
                }

                cashCollection.push(pendingTomorrow);
            }
        }
    });
    
    // reloaner with the new loan already listed: one row (the new loan), previous closed loan row dropped
    cashCollection = mergeReloanRows(cashCollection);
    const hasGroupLeader = hasValidGroupLeader(cashCollection);
    setHasGroupLeader(hasGroupLeader);

    // totals
    cashCollection = [...cashCollection].map(cc => {
        let updateOtherIncome = safeNumber(cc.otherIncome);
        let csfIn = safeNumber(cc.csfIn);

        if (csfEnabledNow && !hasGroupLeader && cc.status === 'active' && (!cc.remarks || (cc.remarks && !LOR_NO_CSF_IN_REMARKS.includes(cc.remarks.value)))) {
            csfIn = cc.csfIn > 0 ? cc.csfIn : transactionSettings.minCsfCollection;
        }

        const totalCollection = (
            safeNumber(cc.mcbuCol) + 
            safeNumber(cc.csfCollection) + 
            safeNumber(cc.paymentCollection) + 
            safeNumber(cc.admissionCollection) + 
            safeNumber(cc.lrfCollection) + 
            safeNumber(cc.cbhbCollection) + 
            safeNumber(cc.addHospitalization) + 
            safeNumber(updateOtherIncome) + 
            safeNumber(csfIn) 
        ) - (
            safeNumber(cc.mcbuWithdrawal) + 
            safeNumber(cc.csfWithdrawal) + 
            safeNumber(cc.mcbuReturnAmt)
        );
        
        return {
            ...cc,
            mcbuCol: safeNumber(cc.mcbuCol),
            csfIn: csfIn,
            csfInStr: csfIn > 0 ? formatPricePhp(csfIn) : '-',
            otherIncome: updateOtherIncome,
            otherIncomeStr: updateOtherIncome > 0 ? formatPricePhp(updateOtherIncome) : '-',
            totalCollection: totalCollection
        };
    });

    const hasDraft = cashCollection.filter(cc => cc.draft);
    if (hasDraft.length > 0) {
        if (!groupIsClosed) setEditMode(true);
        setHasDraft(true);
        setDraftsCollection(hasDraft);
        console.log('Drafts Collection found: ', hasDraft)
    }

    const hasPrevDraft = cashCollection.filter(cc => cc.previousDraft);
    if (hasPrevDraft.length > 0) {
        setPrevDraft(true);

        if (type !== 'filter') {
            cashCollection.filter(cc => cc.status == 'completed').map(cc => {
                let origCCIdx = cashCollection.findIndex(oc => oc.slotNo == cc.slotNo);
                if (origCCIdx > -1) {
                    let origCC = {...cashCollection[origCCIdx]};
                    origCC.remarks = origCC.history.remarks;
                    cashCollection[origCCIdx] = origCC;
                }
            });
        }
    } else {
        setPrevDraft(false);
    }

    const haveReverted = cashCollection.filter(cc => cc.reverted);
    if (haveReverted.length > 0) {
        if (!groupIsClosed) setEditMode(true); // closed group stays read-only until it is reopened
        setRevertMode(true);
        console.log('Reverted Collection found: ', haveReverted)
    }

    // A pre-save row created after the rest of the group was submitted would otherwise stay locked
    // (submitted rows turn editMode off). Re-open the register for it; submitted rows stay non-editable.
    if (!groupIsClosed && hasActionablePreSaveRow(cashCollection, { groupDay: selectedGroup?.day, dayName, isWeekend, isHoliday })) {
        setEditMode(true);
    }
    cashCollection.sort((a, b) => a.slotNo - b.slotNo);
    // ---- end of extracted body ----

    return { rows: cashCollection, groupIsClosed, effects };
}
