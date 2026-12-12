import { Text } from "@/components/AppText";
import { ListSkeleton } from "@/components/ListSkeleton";
import { EmptyState, ErrorBanner } from "@/components/StatusViews";
import { BigButton, Card, Pill } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { getOfflineMode } from "@/offline/mode";
import { queueSave, queuedForGroup, type OutboxItem } from "@/offline/outbox";
import { readThrough } from "@/offline/snapshot";
import { getErrorMessage } from "@/services/api";
import {
  getGroup,
  getGroupCollection,
  getLorSettings,
  preSaveCollections,
  rollbackTransaction,
  saveCollection,
  saveMcbuInterest,
  saveMcbuWithdrawal,
  SaveRefused,
  type LorMode,
} from "@/services/lor";
import { peso } from "@/utils/format";
import {
  buildRows,
  buildSave,
  cancelClose,
  canEditAmount,
  canOffsetUseMcbu,
  confirmClose,
  offsetUseMcbu,
  canEditCsf,
  canEditMcbu,
  canEditRemarks,
  canSelectForRevert,
  checkRevert,
  showRevertSelect,
  changeEntry,
  checkField,
  lastFiveWeekdays,
  remarksFor,
  showWithdrawal,
  startWithdrawal,
  validate,
  validateWithdrawal,
  withdrawalLimits,
  withdrawalRequest,
  type EditRules,
  type EntryType,
  type RemarkOption,
  type Row,
  type SheetState,
} from "@/utils/lor-sheet";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams } from "expo-router";
import moment from "moment";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, Switch, TextInput, View } from "react-native";

// Group collection sheet (web: transactions/{daily,weekly}-cash-collection/client/[uuid]).
// Rows, entry rules, totals, checks and the save payload all come from the shared lms
// LOR engine, so an entry here posts what the web would post.

const dash = (v: any) => (v === undefined || v === null || v === "" || v === 0 ? "-" : String(v));
const errText = (e: unknown) => {
  const m = getErrorMessage(e);
  return m === "Something went wrong. Please try again." && e instanceof Error ? e.message : m;
};

export default function GroupSheetScreen() {
  const { groupId, name, date, mode: modeParam } = useLocalSearchParams<{ groupId: string; name?: string; date?: string; mode?: LorMode }>();
  const { user } = useAuth();
  const mode: LorMode = modeParam ?? user?.transactionType ?? "daily";

  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [rules, setRules] = useState<EditRules>({ canTransact: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<null | "draft" | "submit">(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remarkFor, setRemarkFor] = useState<number | null>(null);
  const [openSlot, setOpenSlot] = useState<number | null>(null);
  const [closeLoan, setCloseLoan] = useState<Row | null>(null);
  const [withdrawFor, setWithdrawFor] = useState<Row | null>(null);
  // Ids of a save that may not have reached lms. Tapping again with the same entries
  // resends with the same ids, and lms answers once (see lms request_receipts).
  const pending = useRef<{ key: string; interestId: string; saveId: string } | null>(null);
  // Revert: selected slot numbers, and the ids of a revert that may not have reached lms.
  const [revertMode, setRevertMode] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [reverting, setReverting] = useState(false);
  const keepLater = useRef<{ payload: any; ids: { interestId: string; saveId: string }; draft: boolean; interestSaved: boolean } | null>(null);
  const [queued, setQueued] = useState<OutboxItem[]>([]);
  const [offlineOn, setOfflineOn] = useState(false);
  const [copyFrom, setCopyFrom] = useState<string | null>(null);
  const revertIds = useRef<{ key: string; id: string; confirmedId: string } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const offlineMode = await getOfflineMode();
      setOfflineOn(!!offlineMode);
      const settingsSnap = await readThrough(`settings:${user.designatedBranchId}`, () => getLorSettings(user.designatedBranchId));
      const settings = settingsSnap.value;
      const showDate = date ?? settings.currentDate;
      const day = moment(settings.currentDate).day();
      const isWeekend = day === 0 || day === 6;
      const isHoliday = settings.holidays.includes(moment(settings.currentDate).format("MM-DD"));
      const isToday = showDate === settings.currentDate;
      if (mode === "weekly" && isToday && !isWeekend && !isHoliday) {
        // The web logs and carries on if this fails.
        if (!settingsSnap.fromPhone) await preSaveCollections(groupId, settings.currentDate, user._id).catch(() => undefined);
      }
      const type = isToday ? "current" : "filter";
      const [groupSnap, collSnap] = await Promise.all([
        readThrough(`group:${groupId}`, () => getGroup(groupId)),
        readThrough(`coll:${groupId}:${mode}:${showDate}:${type}`, () => getGroupCollection({ groupId, mode, date: showDate, type })),
      ]);
      const group = groupSnap.value;
      const coll = collSnap.value;
      const phoneCopy = [settingsSnap, groupSnap, collSnap].find((x) => x.fromPhone);
      setCopyFrom(phoneCopy ? phoneCopy.savedAt : null);
      const base: SheetState = {
        mode,
        date: showDate,
        currentDate: settings.currentDate,
        currentTime: settings.currentTime,
        currentUser: user,
        currentGroup: group,
        transactionSettings: settings.transactionSettings,
        csfEnabled: coll.csfEnabled,
        last5DaysOfTheMonth: lastFiveWeekdays(settings.currentDate, settings.holidays),
        isWeekend,
        isHoliday,
        editMode: false,
        groupSummaryIsClose: false,
        hasGroupLeader: false,
        hasDraft: false,
        prevDraft: false,
        loan: null,
        groupClients: [],
        data: [],
      };
      setSheet(buildRows(base, coll.response));
      setRules({ canTransact: (user.role?.rep ?? 0) > 2 && !isWeekend && !isHoliday && !settings.branch?.lockTransaction });
      setNotice(
        isWeekend || isHoliday
          ? "No collection today (weekend or holiday)."
          : settings.branch?.lockTransaction
          ? "Transactions are locked for this branch."
          : null
      );
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [user, groupId, mode, date]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (user) queuedForGroup(user._id, groupId).then(setQueued).catch(() => setQueued([]));
  }, [user, groupId, sheet]);

  const onFieldDone = (index: number, col: "mcbuCol" | "csfCol") => {
    if (!sheet) return;
    const v = col === "mcbuCol" ? sheet.data[index]?.mcbuCol : sheet.data[index]?.csfCollection;
    const out = checkField(sheet, index, col, v === undefined || v === null ? "" : String(v));
    setSheet(out.state);
    if (out.message) Alert.alert("Check this entry", out.message);
  };

  const onEntry = (index: number, type: EntryType, value: any) => {
    if (!sheet) return;
    const out = changeEntry(sheet, index, type, value);
    const errors = out.messages.filter((m) => m.level === "error").map((m) => m.text);
    if (out.needsWeb) Alert.alert("Use the website", out.needsWeb);
    else if (errors.length) Alert.alert("Check this entry", errors.join("\n\n"));
    setSheet(out.state);
    if (out.closeLoan) setCloseLoan(out.closeLoan);
  };

  // web: handleSaveUpdate (v2 path)
  const onSave = async (draft: boolean) => {
    if (!sheet) return;
    if (sheet.data.some((cc) => cc.groupStatus === "closed")) {
      Alert.alert("Group closed", "Updating this record is not allowed since the Group Summary is already closed by the Branch Manager.");
      return;
    }
    if (sheet.data.some((cc) => cc.mcbuWithdrawFlag)) {
      Alert.alert("Please wait", "Withdrawal is still calculating. Please tap the button again.");
      return;
    }
    const errors = validate(sheet, draft);
    if (errors.length) {
      Alert.alert("Please fix these first", errors.join("\n\n"));
      return;
    }
    setSaving(draft ? "draft" : "submit");
    try {
      const payload = buildSave(sheet, draft);
      const key = JSON.stringify([
        payload.interestOnlyRows.map((cc) => [cc._id, cc.mcbuInterest]),
        payload.save ? payload.cashCollection : null,
      ]);
      if (pending.current?.key !== key) pending.current = { key, interestId: uuidv4(), saveId: uuidv4() };
      const ids = pending.current;
      let interestSaved = false;
      keepLater.current = { payload, ids, draft, interestSaved: false };
      if (offlineOn || copyFrom) {
        // Offline mode: straight to the outbox (never sent yet, so it can still be edited).
        await keepOnPhone(false);
        return;
      }
      if (payload.interestOnlyRows.length > 0) {
        const res = await saveMcbuInterest(
          sheet.currentDate,
          payload.interestOnlyRows.map((cc) => ({ cashCollectionId: cc._id, mcbuInterest: cc.mcbuInterest })),
          ids.interestId
        );
        if (!res?.success) {
          const failed = payload.interestOnlyRows.find((cc) => cc._id === res?.cashCollectionId);
          throw new SaveRefused(`${failed?.fullName ? failed.fullName + ": " : ""}${res?.message || "MCBU interest could not be saved."} Nothing was saved.`);
        }
        interestSaved = true;
        keepLater.current.interestSaved = true;
      }
      if (payload.save && payload.cashCollection) {
        const res = await saveCollection(payload.cashCollection, ids.saveId);
        pending.current = null;
        Alert.alert("Saved", (draft ? "Draft saved." : "Payment collection submitted.") + (res?.replayed ? " (It had already reached LMS.)" : ""));
        await load();
      } else if (interestSaved) {
        pending.current = null;
        Alert.alert("Saved", "MCBU interest saved.");
        await load();
      } else {
        Alert.alert("Nothing to save", "No active data to be saved.");
      }
    } catch (e) {
      if (e instanceof SaveRefused) {
        pending.current = null;
        Alert.alert("Not saved", e.message);
      } else {
        // No answer from lms: it may or may not have saved. Same ids on the next tap,
        // or keep it on the phone and let the outbox send it (same ids, so still once).
        Alert.alert(
          "No answer from LMS",
          `${errText(e)}\n\nTap the button again when you have signal, or keep it on this phone and it will be sent automatically. Either way it won't be posted twice.`,
          [
            { text: "Try again later", style: "cancel" },
            { text: "Keep on phone", onPress: () => void keepOnPhone(true) },
          ]
        );
      }
    } finally {
      setSaving(null);
    }
  };

  // web: handleNewRevert. Same guards, same endpoint; lms may ask to confirm (a pending new loan stays).
  const sendRevert = async (selected: Row[], confirmed: boolean) => {
    const key = JSON.stringify(selected.map((r) => r._id));
    if (revertIds.current?.key !== key) revertIds.current = { key, id: uuidv4(), confirmedId: uuidv4() };
    const ids = revertIds.current;
    setReverting(true);
    try {
      const res = await rollbackTransaction(selected, confirmed, confirmed ? ids.confirmedId : ids.id);
      if (res?.requiresConfirmation && !confirmed) {
        setReverting(false);
        Alert.alert("Roll back?", res.message ?? "Please confirm.", [
          { text: "Cancel", style: "cancel" },
          { text: "Yes, roll back", style: "destructive", onPress: () => void sendRevert(selected, true) },
        ]);
        return;
      }
      revertIds.current = null;
      if (res?.success) {
        setRevertMode(false);
        setPicked(new Set());
        Alert.alert("Reverted", `Selected ${selected.length > 1 ? "rows were" : "row was"} reverted.`);
        await load();
      } else {
        const reasons = Array.isArray(res?.details) ? res.details.map((d: any) => d.reason).filter(Boolean).join("\n") : "";
        Alert.alert("Not reverted", [res?.message || "Revert failed.", reasons].filter(Boolean).join("\n"));
      }
    } catch (e) {
      Alert.alert(
        "No answer from LMS",
        `${errText(e)}\n\nCheck your signal and tap Revert again. If it already went through, it won't be done twice.`
      );
    } finally {
      setReverting(false);
    }
  };

  const onRevert = () => {
    if (!sheet) return;
    const selected = sheet.data.filter((cc) => picked.has(cc.slotNo) && canSelectForRevert(sheet, cc));
    const err = checkRevert(sheet, selected);
    if (err) {
      Alert.alert("Revert", err);
      return;
    }
    Alert.alert("Revert transaction?", `Revert ${selected.map((r) => r.fullName).join(", ")}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Yes, revert", style: "destructive", onPress: () => void sendRevert(selected, false) },
    ]);
  };

  // Offline: put the save that got no answer into the outbox, with the ids it was sent with.
  const keepOnPhone = async (triedOnline = true) => {
    const k = keepLater.current;
    if (!k || !sheet || !user) return;
    try {
      const label = `${name ?? "Group"}: ${k.draft ? "draft" : "collection"} ${moment(sheet.currentDate).format("MMM D")}`;
      if (k.payload.interestOnlyRows.length > 0 && !k.interestSaved) {
        await queueSave({
          requestId: k.ids.interestId, userId: user._id, kind: "mcbu-interest", triedOnline,
          endpoint: "/v2/transactions/cash-collections/save-mcbu-interest",
          payload: { currentDate: sheet.currentDate, rows: k.payload.interestOnlyRows.map((cc: Row) => ({ cashCollectionId: cc._id, mcbuInterest: cc.mcbuInterest })) },
          groupId, entryDate: sheet.currentDate, label: `${label} (MCBU interest)`, replaceSameGroup: true,
        });
      }
      if (k.payload.save && k.payload.cashCollection) {
        await queueSave({
          requestId: k.ids.saveId, userId: user._id, kind: "collection", triedOnline,
          endpoint: "/v2/transactions/cash-collections/saveV2",
          payload: { ...k.payload.cashCollection, _clientTimestamp: new Date().toISOString(), _retryAttempt: 0 },
          groupId, entryDate: sheet.currentDate, label, replaceSameGroup: true,
        });
      }
      pending.current = null;
      keepLater.current = null;
      Alert.alert("Kept on this phone", "It will be sent when there is signal. See Unsent entries on the Collection tab.");
      setQueued(await queuedForGroup(user._id, groupId).catch(() => []));
    } catch (err) {
      Alert.alert("Could not keep it", errText(err));
    }
  };

  const rows = useMemo(
    () => (sheet?.data ?? []).map((cc, index) => ({ cc, index })).filter(({ cc }) => cc.status !== "totals"),
    [sheet]
  );
  const totals = sheet?.data.find((cc) => cc.status === "totals");
  const showSave = !!sheet && rules.canTransact && sheet.editMode && sheet.date === sheet.currentDate;
  const canRevert = !!sheet && showRevertSelect(sheet);

  return (
    <KeyboardAvoidingView className="flex-1 bg-gray-50" behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: name ?? "Group" }} />
      {loading && !sheet ? (
        <ListSkeleton rows={6} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={() => void load()} />
      ) : !sheet ? null : (
        <FlatList
          data={rows}
          keyExtractor={({ cc }) => String(cc.slotNo)}
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
          onRefresh={() => void load()}
          refreshing={loading}
          ListHeaderComponent={
            <View className="gap-3 mb-2">
              <Card>
                <View className="flex-row justify-between items-center">
                  <Text className="text-gray-900 text-lg font-bold">{moment(sheet.date).format("ddd, MMM D, YYYY")}</Text>
                  <Pill
                    label={sheet.groupSummaryIsClose ? "Closed" : sheet.editMode ? "Open" : "View only"}
                    tone={sheet.groupSummaryIsClose ? "neutral" : sheet.editMode ? "good" : "warn"}
                  />
                </View>
                <Text className="text-gray-600 text-base mt-1">{mode === "daily" ? "Daily" : "Weekly"} collection</Text>
                {notice ? <Text className="text-amber-800 text-base mt-2">{notice}</Text> : null}
                {offlineOn || copyFrom ? (
                  <Text className="text-amber-800 text-base mt-2">
                    {offlineOn ? "Offline mode is on: saves stay on this phone and are sent when there is signal. " : ""}
                    {copyFrom ? `Showing the copy downloaded ${moment(copyFrom).format("MMM D, h:mm A")}.` : ""}
                  </Text>
                ) : null}
                {queued.length > 0 ? (
                  <Text className="text-amber-800 text-base mt-2">
                    {queued.some((q) => q.status === "conflict")
                      ? "A save for this group was refused by LMS and needs the Branch Manager. See Unsent entries."
                      : "A save for this group is on this phone, waiting for signal. The sheet below does not show it yet."}
                  </Text>
                ) : null}
                {sheet.hasDraft ? <Text className="text-brand-700 text-base mt-2">This group has a saved draft.</Text> : null}
                {canRevert ? (
                  <View className="mt-3">
                    <BigButton
                      label={revertMode ? "Cancel revert" : "Revert transactions"}
                      icon="arrow-undo-outline"
                      variant="secondary"
                      disabled={reverting}
                      onPress={() => {
                        setRevertMode(!revertMode);
                        setPicked(new Set());
                      }}
                    />
                  </View>
                ) : null}
              </Card>
              {totals ? <TotalsCard t={totals} /> : null}
            </View>
          }
          ListEmptyComponent={<EmptyState message="No clients in this group." />}
          renderItem={({ item: { cc, index } }) => (
            <SlotCard
              cc={cc}
              revertPick={
                revertMode && canSelectForRevert(sheet, cc)
                  ? {
                      checked: picked.has(cc.slotNo),
                      onToggle: () => {
                        const next = new Set(picked);
                        if (next.has(cc.slotNo)) next.delete(cc.slotNo);
                        else next.add(cc.slotNo);
                        setPicked(next);
                      },
                    }
                  : undefined
              }
              revertLocked={revertMode && !!cc.clientId && !canSelectForRevert(sheet, cc) && (cc.bmRevertCount || 0) >= 1}
              expanded={openSlot === cc.slotNo}
              onToggle={() => setOpenSlot(openSlot === cc.slotNo ? null : cc.slotNo)}
              editAmount={canEditAmount(sheet, rules, cc)}
              editMcbu={canEditMcbu(sheet, cc)}
              editCsf={canEditCsf(sheet, rules, cc)}
              editRemarks={canEditRemarks(sheet, rules, cc)}
              onChange={(type, v) => onEntry(index, type, v)}
              onFieldDone={(col) => onFieldDone(index, col)}
              onPickRemark={() => setRemarkFor(index)}
              onWithdraw={
                rules.canTransact && !sheet.groupSummaryIsClose && showWithdrawal(sheet, cc)
                  ? () => {
                      const err = startWithdrawal(sheet, cc);
                      if (err) Alert.alert("MCBU withdrawal", err);
                      else setWithdrawFor(cc);
                    }
                  : undefined
              }
            />
          )}
          ListFooterComponent={
            revertMode ? (
              <View className="gap-3 mt-4">
                <BigButton label={`Revert selected (${picked.size})`} icon="arrow-undo-outline" loading={reverting} disabled={reverting || picked.size === 0} onPress={onRevert} />
              </View>
            ) : showSave ? (
              <View className="gap-3 mt-4">
                <BigButton label="Submit collection" icon="checkmark-circle-outline" loading={saving === "submit"} disabled={!!saving} onPress={() => void onSave(false)} />
                <BigButton label="Save draft" variant="secondary" icon="save-outline" loading={saving === "draft"} disabled={!!saving} onPress={() => void onSave(true)} />
              </View>
            ) : undefined
          }
        />
      )}
      {sheet && withdrawFor ? (
        <WithdrawalDialog
          sheet={sheet}
          row={withdrawFor}
          onClose={(saved) => {
            setWithdrawFor(null);
            // web: closing the drawer reloads the sheet
            if (saved) void load();
          }}
        />
      ) : null}
      {sheet && closeLoan ? (
        <CloseAccountDialog
          closeLoan={closeLoan}
          onCancel={() => {
            setSheet(cancelClose(sheet, closeLoan));
            setCloseLoan(null);
          }}
          onSubmit={(text) => {
            const r = confirmClose(sheet, closeLoan, text);
            if (r.error) return r.error;
            setSheet(r.state);
            setCloseLoan(null);
            return null;
          }}
        />
      ) : null}
      <RemarkPicker
        visible={remarkFor !== null}
        options={remarksFor(mode)}
        current={remarkFor !== null ? sheet?.data[remarkFor]?.remarks : null}
        onClose={() => setRemarkFor(null)}
        onPick={(opt) => {
          const idx = remarkFor;
          setRemarkFor(null);
          if (idx !== null) onEntry(idx, "remarks", opt);
        }}
      />
    </KeyboardAvoidingView>
  );
}

function Line({ label, value, bold }: { label: string; value: any; bold?: boolean }) {
  return (
    <View className="flex-row justify-between py-1">
      <Text className="text-gray-600 text-base">{label}</Text>
      <Text className={`text-gray-900 text-base ${bold ? "font-semibold" : ""}`}>{dash(value)}</Text>
    </View>
  );
}

function TotalsCard({ t }: { t: Row }) {
  return (
    <Card>
      <Text className="text-gray-900 text-lg font-bold mb-2">Group totals</Text>
      <Line label="Target" value={t.targetCollectionStr} bold />
      <Line label="Actual collection" value={t.paymentCollectionStr} bold />
      <Line label="MCBU collection" value={t.mcbuColStr} bold />
      <Line label="CSF collection" value={t.csfCollectionStr} bold />
      <Line label="Excess" value={t.excessStr} bold />
      <Line label="Past due" value={t.pastDueStr} bold />
      <View className="flex-row justify-between pt-2 mt-1 border-t border-gray-100">
        <Text className="text-gray-900 text-base font-bold">Total collection</Text>
        <Text className="text-gray-900 text-lg font-bold">{peso(t.totalCollection ?? 0)}</Text>
      </View>
    </Card>
  );
}

function SlotCard({
  cc,
  revertPick,
  revertLocked,
  expanded,
  onToggle,
  editAmount,
  editMcbu,
  editCsf,
  editRemarks,
  onChange,
  onPickRemark,
  onWithdraw,
  onFieldDone,
}: {
  cc: Row;
  revertPick?: { checked: boolean; onToggle: () => void };
  revertLocked?: boolean;
  expanded: boolean;
  onToggle: () => void;
  editAmount: boolean;
  editMcbu: boolean;
  editCsf: boolean;
  editRemarks: boolean;
  onChange: (type: EntryType, v: string) => void;
  onPickRemark: () => void;
  onWithdraw?: () => void;
  onFieldDone: (col: "mcbuCol" | "csfCol") => void;
}) {
  if (!cc.clientId) {
    return (
      <View className="bg-white/60 rounded-2xl px-4 py-3 flex-row gap-3">
        <Text className="text-gray-500 text-base w-8">{cc.slotNo}</Text>
        <Text className="text-gray-500 text-base">Open slot</Text>
      </View>
    );
  }
  const remarkLabel = cc.remarks?.label && cc.remarks.label !== "Remarks" ? (cc.remarks.label as string) : null;
  return (
    <View className={`bg-white rounded-2xl p-4 shadow-sm ${cc.error ? "border-2 border-danger" : ""}`}>
      {revertPick ? (
        <Pressable
          onPress={revertPick.onToggle}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: revertPick.checked }}
          accessibilityLabel={`Select ${cc.fullName} for revert`}
          className="flex-row items-center gap-2 min-h-[44px] mb-2"
        >
          <Ionicons name={revertPick.checked ? "checkbox" : "square-outline"} size={26} color={revertPick.checked ? "#b45309" : "#6b7280"} />
          <Text className="text-gray-800 text-base">Revert this slot</Text>
        </Pressable>
      ) : revertLocked ? (
        <View className="flex-row items-center gap-2 mb-2">
          <Ionicons name="lock-closed" size={18} color="#d97706" />
          <Text className="text-amber-800 text-base">BM revert already used. Only a higher-level manager can revert this.</Text>
        </View>
      ) : null}
      <Pressable onPress={onToggle} accessibilityRole="button" className="flex-row items-start gap-3 min-h-[48px]">
        <Text className="text-gray-500 text-base w-8 font-semibold">{cc.slotNo}</Text>
        <View className="flex-1">
          <Text className="text-gray-900 text-lg font-semibold">
            {cc.fullName}
            {cc.groupLeader ? "  (GL)" : ""}
          </Text>
          <Text className="text-gray-600 text-base">
            Balance {dash(cc.loanBalanceStr)} · {dash(cc.noOfPaymentStr)} · Target {dash(cc.targetCollectionStr)}
          </Text>
          {remarkLabel && !editRemarks ? <Text className="text-gray-700 text-base">{remarkLabel}</Text> : null}
        </View>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={22} color="#6b7280" />
      </Pressable>

      {(editAmount || editMcbu || editCsf) && (
        <View className="flex-row gap-2 mt-3">
          {editAmount && <Amount label="Actual" value={cc.paymentCollection} onChange={(v) => onChange("amount", v)} />}
          {editMcbu && <Amount label="MCBU" value={cc.mcbuCol} onChange={(v) => onChange("mcbuCol", v)} onDone={() => onFieldDone("mcbuCol")} error={cc.mcbuError} />}
          {editCsf && <Amount label="CSF" value={cc.csfCollection} onChange={(v) => onChange("csfCol", v)} onDone={() => onFieldDone("csfCol")} error={cc.csfError} />}
        </View>
      )}
      {!editAmount && <Line label="Actual collection" value={cc.paymentCollectionStr} bold />}
      {!editMcbu && <Line label="MCBU collection" value={cc.mcbuColStr} />}

      {cc.closeRemarks ? <Text className="text-gray-700 text-base mt-2">Close remarks: {cc.closeRemarks}</Text> : null}

      {editRemarks && (
        <Pressable
          onPress={onPickRemark}
          accessibilityRole="button"
          accessibilityLabel="Remarks"
          className="min-h-[48px] mt-3 rounded-xl border border-gray-300 px-3 flex-row items-center justify-between"
        >
          <Text className={`text-base ${remarkLabel ? "text-gray-900" : "text-gray-500"}`}>{remarkLabel ?? "Remarks"}</Text>
          <Ionicons name="chevron-down" size={20} color="#6b7280" />
        </Pressable>
      )}

      {expanded && (
        <View className="mt-3 pt-3 border-t border-gray-100">
          <Line label="Advance credit" value={cc.advanceDays} />
          <Line label="Co-maker" value={cc.coMaker} />
          <Line label="Cycle" value={cc.loanCycle} />
          <Line label="MCBU" value={cc.mcbuStr} />
          <Line label="CSF" value={cc.csfStr} />
          <Line label="Loan release w/ SC" value={cc.amountReleaseStr} />
          <Line label="Current release" value={cc.currentReleaseAmountStr} />
          <Line label="Excess" value={cc.excessStr} />
          <Line label="Mispayments" value={cc.noMispaymentStr} />
          <Line label="Past due" value={cc.pastDueStr} />
          {cc.hasMcbuWithdrawal || cc.hasCsfWithdrawal ? (
            <Line
              label={cc.mcbuWithdrawalIsPending || cc.csfWithdrawalIsPending ? "Withdrawal (pending)" : "Withdrawal"}
              value={[cc.mcbuWithdrawalStr, cc.csfWithdrawalStr].filter((v) => v && v !== "-").join(" + ")}
            />
          ) : null}
          {onWithdraw ? (
            <View className="mt-3">
              <BigButton label="MCBU withdrawal" icon="wallet-outline" variant="secondary" onPress={onWithdraw} />
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function Amount({
  label,
  value,
  onChange,
  onDone,
  error,
}: {
  label: string;
  value: any;
  onChange: (v: string) => void;
  onDone?: () => void;
  error?: boolean;
}) {
  return (
    <View className="flex-1">
      <Text className="text-gray-600 text-sm mb-1">{label}</Text>
      <TextInput
        className={`min-h-[48px] rounded-xl border bg-gray-50 px-3 text-lg text-gray-900 ${error ? "border-danger border-2" : "border-gray-300"}`}
        keyboardType="number-pad"
        onEndEditing={onDone}
        selectTextOnFocus
        value={value === undefined || value === null ? "" : String(value)}
        // web: normalizeNumberInput drops leading zeros ("05" -> "5")
        onChangeText={(t) => onChange(/^-?0\d/.test(t) ? String(parseFloat(t)) : t)}
        accessibilityLabel={label}
      />
    </View>
  );
}

function RemarkPicker({
  visible,
  options,
  current,
  onClose,
  onPick,
}: {
  visible: boolean;
  options: RemarkOption[];
  current?: RemarkOption | null;
  onClose: () => void;
  onPick: (o: RemarkOption) => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/40" onPress={onClose} accessibilityLabel="Close" />
      <View className="bg-white rounded-t-3xl max-h-[70%] pb-8">
        <View className="flex-row justify-between items-center px-5 py-2 border-b border-gray-100">
          <Text className="text-gray-900 text-lg font-bold">Remarks</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" className="min-h-[48px] min-w-[48px] items-center justify-center">
            <Ionicons name="close" size={26} color="#374151" />
          </Pressable>
        </View>
        <FlatList
          data={options}
          keyExtractor={(o) => o.value || "none"}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onPick(item)}
              accessibilityRole="button"
              className="min-h-[52px] px-5 flex-row items-center justify-between border-b border-gray-50"
            >
              <Text className="text-gray-900 text-base">{item.value ? item.label : "No remarks"}</Text>
              {current?.value === item.value ? <Ionicons name="checkmark" size={22} color="#0f6fde" /> : null}
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

// web: "Close Account Remarks" dialog of the LOR pages
function CloseAccountDialog({
  closeLoan,
  onCancel,
  onSubmit,
}: {
  closeLoan: Row;
  onCancel: () => void;
  onSubmit: (remarks: string) => string | null;
}) {
  const [text, setText] = useState("");
  const [useMcbu, setUseMcbu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal visible animationType="fade" transparent onRequestClose={onCancel}>
      <KeyboardAvoidingView className="flex-1 bg-black/40 justify-center px-5" behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View className="bg-white rounded-3xl p-5">
          <Text className="text-gray-900 text-xl font-bold">Close account</Text>
          <Text className="text-gray-600 text-base mt-1">
            {closeLoan.fullName} · {closeLoan.remarks?.label ?? "For Close/Offset"}
          </Text>
          {canOffsetUseMcbu(closeLoan) ? (
            <View className="flex-row items-center justify-between mt-4 min-h-[48px]">
              <Text className="text-gray-900 text-base flex-1">Use MCBU as payment</Text>
              <Switch
                value={useMcbu}
                onValueChange={(v) => {
                  const r = offsetUseMcbu(closeLoan, v);
                  setError(r.error ?? null);
                  setUseMcbu(r.checked);
                  if (r.remarks) setText(r.remarks);
                }}
                accessibilityLabel="Use MCBU as payment"
              />
            </View>
          ) : null}
          <Text className="text-gray-800 text-base font-semibold mt-4 mb-2">Reason</Text>
          <TextInput
            className="min-h-[110px] rounded-xl border border-gray-300 bg-gray-50 p-3 text-base text-gray-900"
            multiline
            textAlignVertical="top"
            placeholder="Enter remarks..."
            value={text}
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            accessibilityLabel="Close account remarks"
          />
          {error ? <Text className="text-red-700 text-base mt-2">{error}</Text> : null}
          <View className="gap-3 mt-5">
            <BigButton label="Submit" onPress={() => setError(onSubmit(text))} />
            <BigButton label="Cancel" variant="secondary" onPress={onCancel} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// web: AddUpdateMcbuWithdrawalDrawer (origin 'collection', mode 'add')
function WithdrawalDialog({ sheet, row, onClose }: { sheet: SheetState; row: Row; onClose: (saved: boolean) => void }) {
  const limits = useMemo(() => withdrawalLimits(sheet, row), [sheet, row]);
  const [mcbuAmount, setMcbuAmount] = useState("");
  const [csfAmount, setCsfAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef<{ key: string; id: string } | null>(null);

  const { user } = useAuth();
  const [canKeep, setCanKeep] = useState(false);
  // Offline: the withdrawal that got no answer goes to the outbox with the id it was sent with.
  const keep = async (triedOnline = true) => {
    const amounts = { mcbuAmount: mcbuAmount || "0", csfAmount: csfAmount || "0" };
    if (!requestId.current || !user) return;
    try {
      await queueSave({
        requestId: requestId.current.id, userId: user._id, kind: "withdrawal", triedOnline,
        endpoint: "/v2/transactions/mcbu-withdrawal/save/",
        payload: withdrawalRequest(sheet, row, amounts),
        groupId: row.groupId, entryDate: sheet.currentDate, label: `MCBU withdrawal: ${row.fullName}`,
      });
      Alert.alert("Kept on this phone", "It will be sent when there is signal. It is pending until the Branch Manager approves it.");
      onClose(false);
    } catch (e) {
      setError(errText(e));
    }
  };

  const submit = async () => {
    setCanKeep(false);
    const amounts = { mcbuAmount: mcbuAmount || "0", csfAmount: csfAmount || "0" };
    const err = validateWithdrawal(amounts, limits);
    if (err) {
      setError(err);
      return;
    }
    const key = `${amounts.mcbuAmount}|${amounts.csfAmount}`;
    if (requestId.current?.key !== key) requestId.current = { key, id: uuidv4() };
    if (await getOfflineMode()) {
      await keep(false);
      return;
    }
    setBusy(true);
    try {
      const res = await saveMcbuWithdrawal(withdrawalRequest(sheet, row, amounts), requestId.current.id);
      Alert.alert("Withdrawal sent", "It is pending until the Branch Manager approves it." + (res?.replayed ? " (It had already reached LMS.)" : ""));
      onClose(true);
    } catch (e) {
      if (e instanceof SaveRefused) {
        requestId.current = null;
        setError(e.message);
      } else {
        setError(`${errText(e)}\nTap Submit again when you have signal, or keep it on this phone. It won't be filed twice.`);
        setCanKeep(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={() => onClose(false)}>
      <KeyboardAvoidingView className="flex-1 bg-black/40 justify-end" behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View className="bg-white rounded-t-3xl p-5 pb-10">
          <Text className="text-gray-900 text-xl font-bold">MCBU withdrawal</Text>
          <Text className="text-gray-600 text-base mt-1">
            Slot {row.slotNo} · {row.fullName}
            {limits.isGroupLeader ? " (GL)" : ""}
          </Text>
          <View className="mt-3">
            <Line label="MCBU balance" value={peso(limits.mcbu)} bold />
            <Line label="Can withdraw up to" value={peso(limits.maxMcbu)} bold />
            {limits.allowedCsf && limits.csf > 0 ? <Line label="CSF balance" value={peso(limits.csf)} bold /> : null}
          </View>
          <View className="flex-row gap-2 mt-3">
            <Amount label="MCBU amount" value={mcbuAmount} onChange={(v) => { setMcbuAmount(v); setError(null); }} />
            {limits.isGroupLeader && limits.allowedCsf && limits.csf > 0 ? (
              <Amount label="CSF amount" value={csfAmount} onChange={(v) => { setCsfAmount(v); setError(null); }} />
            ) : null}
          </View>
          {error ? <Text className="text-red-700 text-base mt-2">{error}</Text> : null}
          <View className="gap-3 mt-5">
            <BigButton label="Submit" loading={busy} onPress={() => void submit()} />
            {canKeep ? <BigButton label="Keep on phone, send later" variant="secondary" disabled={busy} onPress={() => void keep(true)} /> : null}
            <BigButton label="Cancel" variant="secondary" disabled={busy} onPress={() => onClose(false)} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
