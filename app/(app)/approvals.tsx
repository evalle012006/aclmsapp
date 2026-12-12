import { Text } from "@/components/AppText";
import { EmptyState, ErrorBanner } from "@/components/StatusViews";
import { BigButton, Card, Pill } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import {
  buildApplicationPayload,
  buildLdfPayload,
  buildRejectPayload,
  collectMissingInfo,
  mapApprovalRow,
} from "@/lib/loan-approval-client";
import { getErrorMessage } from "@/services/api";
import { approvalContext, approvalRows, approveByBatch, ldfUnapprove, listApprovalLoans, rejectLoan, type ApprovalTab } from "@/services/approvals";
import { getLorSettings } from "@/services/lor";
import { peso } from "@/utils/format";
import { Ionicons } from "@expo/vector-icons";
import { router, Stack, useFocusEffect, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, FlatList, Modal, Pressable, TextInput, View } from "react-native";
import { v4 as uuidv4 } from "uuid";

// Branch Manager loan approval, copied from the web's v2 Loan Application page (like LOR):
//   LDF tab          -> LDF approve (approve-by-batch, origin 'ldf') / LDF unapprove
//   Final approval   -> approve-by-batch, origin 'application'
//   Reject           -> loans/reject with a reason
// Gates and blockers come from lms (approval-context); at action time the rows are re-read
// fresh (approval-rows) and the action stops if anything is now blocked or no longer pending.
// Branches on the v2 client flow need the disbursement photo + face check before final
// approval: that opens the web's own DisbursementPhotoModal (loan/final-approve, lms
// /mobile/loan-final-approve) after the same fresh-row check here.

type Ctx = Record<string, { blockers: { message: string }[]; finalBlockers?: { message: string }[]; transactionClosed?: boolean }>;

export default function ApprovalsScreen() {
  const { user } = useAuth();
  const [tab, setTab] = useState<ApprovalTab>("ldf");
  const [loans, setLoans] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<string, { count: number; amount: number }>>({});
  const [ctx, setCtx] = useState<Ctx>({});
  const [currentDate, setCurrentDate] = useState<string>("");
  const [branch, setBranch] = useState<any>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<any | null>(null);
  const [reason, setReason] = useState("");
  // ids of a write that may not have reached lms: same selection + action = same id
  const pending = useRef<{ key: string; id: string } | null>(null);
  const idFor = (key: string) => {
    if (pending.current?.key !== key) pending.current = { key, id: uuidv4() };
    return pending.current.id;
  };

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    setSelected(new Set());
    try {
      const [list, settings] = await Promise.all([
        listApprovalLoans({ tab, branchId: user.designatedBranchId }),
        getLorSettings(user.designatedBranchId),
      ]);
      setLoans(list.loans ?? []);
      setCounts(list.tabCounts ?? {});
      setBranch(settings.branch);
      const ids = (list.loans ?? []).map((l) => l._id);
      if (ids.length) {
        const c = await approvalContext(ids);
        setCtx(c.context ?? {});
        setCurrentDate(c.currentDate);
      } else {
        setCtx({});
        setCurrentDate(settings.currentDate);
      }
    } catch (e) {
      setError(getErrorMessage(e) === "Something went wrong. Please try again." && e instanceof Error ? e.message : getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [user, tab]);

  // Also on return from the final-approval camera step.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (user?.role?.rep !== 3) {
    return <EmptyState message="Loan approval in the app is for Branch Managers." />;
  }

  const blockersOf = (id: string) => {
    const c = ctx[id];
    if (!c) return [{ message: "Checking..." }];
    return tab === "application" ? [...c.blockers, ...(c.finalBlockers ?? [])] : c.blockers;
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else if (blockersOf(id).length === 0) next.add(id);
    setSelected(next);
  };

  // Fresh rows for a write (web: loadFreshRows). null = stop, with the reason shown.
  const fresh = async (ids: string[], origin?: ApprovalTab) => {
    const r = await approvalRows(ids, origin);
    if (r.missing?.length) {
      Alert.alert("List changed", `${r.missing.length} selected loan(s) are no longer pending. The list will refresh.`);
      void load();
      return null;
    }
    const blocked = new Set<string>();
    r.rows.forEach((row) => (r.blockers[row._id] ?? []).forEach((b) => blocked.add(b.message)));
    if (blocked.size) {
      Alert.alert("Cannot approve", [...blocked].join("\n\n"));
      return null;
    }
    return { rows: r.rows.map((row) => mapApprovalRow(row, r.gates[row._id])), currentDate: r.currentDate };
  };

  const finish = (res: any, okMessage: string) => {
    pending.current = null;
    if (res?.success) {
      if (res.withError) Alert.alert("Some loans were not updated", (res.errorMsg ?? []).join("\n") || "Some loans could not be updated.");
      else Alert.alert("Done", okMessage);
      if (res.skippedFaceVerification?.length) {
        Alert.alert("Face verification skipped", res.skippedFaceVerification.map((s: any) => s.clientName || s.clientId).join(", "));
      }
      void load();
    } else {
      Alert.alert("Not updated", res?.message || "The update failed. Please refresh and check.");
    }
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      Alert.alert("No answer from LMS", `${getErrorMessage(e)}\n\nTap again when you have signal. It will not be done twice.`);
    } finally {
      setBusy(null);
    }
  };

  const ids = [...selected];

  const onLdfApprove = () => run("ldf", async () => {
    const f = await fresh(ids, "ldf");
    if (!f) return;
    const problems = collectMissingInfo(f.rows);
    if (problems.length) return void Alert.alert("Missing info", `${problems.join("\n")}\n\nPlease update each missing info before approving.`);
    const res = await approveByBatch({ loanData: buildLdfPayload(f.rows, f.currentDate), origin: "ldf", user }, idFor(`ldf:${ids.sort().join(",")}`));
    finish(res, "Selected loans successfully updated.");
  });

  const onLdfUnapprove = () => run("ldf-unapprove", async () => {
    const res: any = await ldfUnapprove(ids, idFor(`unldf:${ids.sort().join(",")}`));
    pending.current = null;
    if (!res?.success) return void Alert.alert("Not updated", res?.message || "Unable to remove LDF approval.");
    const notes = [
      res.updated > 0 ? `LDF approval removed from ${res.updated} loan(s).` : "",
      res.notApproved?.length ? `${res.notApproved.length} were not LDF approved, nothing changed for them.` : "",
      res.missing?.length ? `${res.missing.length} are no longer pending.` : "",
    ].filter(Boolean);
    Alert.alert("Done", notes.join("\n") || "Nothing changed.");
    void load();
  });

  const onFinalApprove = () => run("application", async () => {
    const f = await fresh(ids, "application");
    if (!f) return;
    if (branch?.clientFlowVersion === "v2") {
      return void router.push(`/loan/final-approve?ids=${encodeURIComponent(f.rows.map((r: any) => r._id).join(","))}` as Href);
    }
    const problems = collectMissingInfo(f.rows);
    if (problems.length) return void Alert.alert("Missing info", `${problems.join("\n")}\n\nPlease update each missing info before approving.`);
    const res = await approveByBatch({ loanData: buildApplicationPayload(f.rows, f.currentDate), origin: "application", user }, idFor(`app:${ids.sort().join(",")}`));
    finish(res, "Selected loans successfully approved.");
  });

  const onReject = () => run("reject", async () => {
    const text = reason.trim();
    if (!text) return void Alert.alert("Reason", "Reject reason is required!");
    const r = await approvalRows([rejecting._id]);
    const row = r.rows?.[0];
    if (!row) {
      setRejecting(null);
      Alert.alert("List changed", "This loan is no longer pending. The list will refresh.");
      return void load();
    }
    if (r.gates[row._id]?.transactionClosed) {
      setRejecting(null);
      return void Alert.alert("Group closed", "Group transaction is already closed for the day.");
    }
    const res: any = await rejectLoan(
      buildRejectPayload(mapApprovalRow(row, r.gates[row._id]), { userId: user!._id, currentDate: r.currentDate, reason: text }),
      idFor(`reject:${row._id}:${text}`)
    );
    pending.current = null;
    if (res?.success) {
      setRejecting(null);
      setReason("");
      Alert.alert("Done", "Loan successfully updated.");
      void load();
    } else Alert.alert("Not rejected", res?.message || "The loan could not be rejected.");
  });

  const TabBtn = ({ k, label }: { k: ApprovalTab; label: string }) => (
    <Pressable onPress={() => setTab(k)} className={`flex-1 min-h-[44px] justify-center rounded-full ${tab === k ? "bg-brand-500" : "bg-white border border-gray-300"}`}>
      <Text className={`text-center text-base font-semibold ${tab === k ? "text-white" : "text-gray-800"}`}>
        {label}{counts[k] ? ` (${counts[k].count})` : ""}
      </Text>
    </Pressable>
  );

  return (
    <View className="flex-1 bg-gray-50">
      <Stack.Screen options={{ title: "Loan approval" }} />
      <FlatList
        data={loans}
        keyExtractor={(l) => l._id}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
        onRefresh={() => void load()}
        refreshing={loading}
        ListHeaderComponent={
          <View className="gap-3 mb-2">
            <View className="flex-row gap-2">
              <TabBtn k="ldf" label="LDF" />
              <TabBtn k="application" label="Final approval" />
            </View>
            {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
            {tab === "application" && branch?.clientFlowVersion === "v2" ? (
              <Card><Text className="text-gray-700 text-base">This branch needs the disbursement photo and face check: Final approve opens the camera step.</Text></Card>
            ) : null}
          </View>
        }
        ListEmptyComponent={loading ? undefined : <EmptyState message="No loans waiting here." />}
        renderItem={({ item: l }) => {
          const blockers = blockersOf(l._id);
          const checked = selected.has(l._id);
          return (
            <Card>
              <Pressable onPress={() => toggle(l._id)} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: blockers.length > 0 }} className="flex-row gap-3 items-start">
                <Ionicons name={blockers.length ? "lock-closed-outline" : checked ? "checkbox" : "square-outline"} size={26} color={blockers.length ? "#9ca3af" : "#0c5bb8"} />
                <View className="flex-1">
                  <Text className="text-gray-900 text-lg font-semibold">{l.fullName ?? `${l.client?.lastName}, ${l.client?.firstName}`}</Text>
                  <Text className="text-gray-600 text-base">{l.groupName ?? l.group?.name} · Slot {l.slotNo} · Cycle {l.loanCycle}</Text>
                  <Text className="text-gray-900 text-base">{peso(l.amountRelease ?? l.principalLoan ?? 0)}</Text>
                  {l.ldfApproved ? <Pill label="LDF approved" tone="good" /> : null}
                  {blockers.map((b, i) => <Text key={i} className="text-amber-800 text-base mt-1">{b.message}</Text>)}
                </View>
              </Pressable>
              <View className="mt-2">
                <BigButton label="Reject" variant="secondary" icon="close-circle-outline" onPress={() => {
                  if (ctx[l._id]?.transactionClosed) return Alert.alert("Group closed", "Group transaction is already closed for the day.");
                  setRejecting(l);
                }} />
              </View>
            </Card>
          );
        }}
        ListFooterComponent={
          selected.size > 0 ? (
            <View className="gap-3 mt-4">
              {tab === "ldf" ? (
                <>
                  <BigButton label={`LDF approve (${selected.size})`} icon="checkmark-circle-outline" loading={busy === "ldf"} disabled={!!busy} onPress={onLdfApprove} />
                  <BigButton label={`Remove LDF approval (${selected.size})`} variant="secondary" loading={busy === "ldf-unapprove"} disabled={!!busy} onPress={onLdfUnapprove} />
                </>
              ) : (
                <BigButton label={`Approve loans (${selected.size})`} icon="checkmark-done-outline" loading={busy === "application"} disabled={!!busy} onPress={onFinalApprove} />
              )}
            </View>
          ) : undefined
        }
      />
      <Modal visible={!!rejecting} transparent animationType="slide" onRequestClose={() => setRejecting(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl p-5 pb-10 gap-3">
            <Text className="text-gray-900 text-xl font-bold">Reject loan</Text>
            <Text className="text-gray-700 text-base">{rejecting?.fullName}</Text>
            <TextInput value={reason} onChangeText={setReason} placeholder="Reason" multiline className="border border-gray-300 rounded-xl p-3 min-h-[80px] text-base" />
            <BigButton label="Reject" variant="danger" loading={busy === "reject"} disabled={!!busy} onPress={onReject} />
            <BigButton label="Cancel" variant="secondary" disabled={!!busy} onPress={() => setRejecting(null)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}
