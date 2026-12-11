import { Text } from "@/components/AppText";
import { ListSkeleton } from "@/components/ListSkeleton";
import { EmptyState, ErrorBanner } from "@/components/StatusViews";
import { BigButton, Card, Pill } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { getErrorMessage } from "@/services/api";
import { listPendingLoans } from "@/services/loans";
import { getSystemDate } from "@/services/collection";
import { peso } from "@/utils/format";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

// Pending loan applications, with the same request as the web list
// (transactions/loan-applications, Pending tab) for a Loan Officer or Branch Manager.
export default function LoansScreen() {
  const { user } = useAuth();
  const rep = user?.role?.rep;
  const q = useQuery({
    queryKey: ["pending-loans", user?._id],
    queryFn: async () => {
      const currentDate = await getSystemDate();
      const params: Record<string, any> =
        rep === 4
          ? { status: "pending", branchId: user!.designatedBranchId, loId: user!._id, mode: user!.transactionType, currentDate }
          : { status: "pending", branchId: user!.designatedBranchId, currentDate };
      const res = await listPendingLoans(params);
      if (!res.success) throw new Error(res.message ?? "Could not load the loan applications.");
      return (res.loans ?? []).sort((a: any, b: any) => (a.pnNumber < b.pnNumber ? -1 : 0));
    },
    enabled: !!user,
  });
  // Branch Managers pick loans to approve; the approval itself runs the web's screen.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const togglePick = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  useFocusEffect(
    useCallback(() => {
      setPicked(new Set());
      void q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <BigButton label="New loan application" icon="add-circle-outline" onPress={() => router.push("/(app)/loan/new" as Href)} />
      <BigButton label="CI investigation" icon="search-outline" variant="secondary" onPress={() => router.push("/(app)/ci" as Href)} />
      <Text className="text-gray-900 text-xl font-bold mt-2">Pending applications</Text>
      {rep === 3 && picked.size > 0 ? (
        <BigButton
          label={`Approve ${picked.size} selected`}
          icon="checkmark-done-outline"
          onPress={() => router.push(`/(app)/loan/approve?ids=${encodeURIComponent([...picked].join(","))}` as Href)}
        />
      ) : null}
      {q.isLoading ? <ListSkeleton rows={3} /> : null}
      {q.error ? <ErrorBanner message={getErrorMessage(q.error)} onRetry={() => void q.refetch()} /> : null}
      {q.data && q.data.length === 0 ? <EmptyState message="No pending loan applications." /> : null}
      {(q.data ?? []).map((l: any) => (
        <Pressable
          key={l._id}
          disabled={rep !== 3}
          onPress={() => togglePick(l._id)}
          accessibilityRole={rep === 3 ? "checkbox" : undefined}
          accessibilityState={rep === 3 ? { checked: picked.has(l._id) } : undefined}
        >
        <Card className={picked.has(l._id) ? "border-2 border-brand-500" : ""}>
          <View className="flex-row justify-between items-start mb-1">
            <Text className="text-gray-900 text-lg font-bold flex-1 pr-2">
              {`${l.client?.lastName ?? ""}, ${l.client?.firstName ?? ""}`.toUpperCase()}
            </Text>
            <View className="flex-row items-center gap-2">
              <Pill label={l.loanFor === "today" ? "Today" : "Tomorrow"} tone="neutral" />
              {rep === 3 ? (
                <Ionicons name={picked.has(l._id) ? "checkbox" : "square-outline"} size={28} color={picked.has(l._id) ? "#0f6fde" : "#6b7280"} />
              ) : null}
            </View>
          </View>
          <Text className="text-gray-600 text-base">
            {l.group?.name} · Slot {l.slotNo} · Cycle {l.loanCycle}
          </Text>
          <Text className="text-gray-600 text-base">PN {l.pnNumber || "—"} · Release {l.dateOfRelease || "—"}</Text>
          <Text className="text-gray-900 text-base font-semibold mt-1">
            {peso(l.principalLoan)} principal · {peso(l.amountRelease)} balance
          </Text>
          {l.guarantorDuplicate ? <Text className="text-warning text-base mt-1">Guarantor flagged for admin review</Text> : null}
          {l.coMakerPending ? <Text className="text-warning text-base mt-1">Co-maker not yet assigned</Text> : null}
        </Card>
        </Pressable>
      ))}
      <Text className="text-gray-500 text-sm mt-2">{rep === 3 ? "Tap applications to pick them for approval. Edit or reject on the LMS website for now." : "Edit or reject applications on the LMS website for now."}</Text>
    </ScrollView>
  );
}
