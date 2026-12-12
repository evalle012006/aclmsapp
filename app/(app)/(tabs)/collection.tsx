import { Text } from "@/components/AppText";
import { ListSkeleton } from "@/components/ListSkeleton";
import { EmptyState, ErrorBanner } from "@/components/StatusViews";
import { Card, Pill } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { useOffline } from "@/offline/useOffline";
import { readThrough } from "@/offline/snapshot";
import { OfflineModeCard } from "@/components/OfflineModeCard";
import { BranchOfflineLocks } from "@/components/BranchOfflineLocks";
import { BranchConflicts } from "@/components/BranchConflicts";
import { getErrorMessage } from "@/services/api";
import { getBranchLos, getGroupSummaries, getLoGroups, getSystemDate } from "@/services/collection";
import type { GroupSummary } from "@/utils/group-summary";
import { peso } from "@/utils/format";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const amount = (v: number) => (v > 0 ? peso(v) : "—");
const count = (v: number) => (v > 0 ? String(v) : "—");

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="w-1/3 py-2 pr-2">
      <Text className="text-xs uppercase text-gray-500">{label}</Text>
      <Text className="text-base font-semibold text-gray-900">{value}</Text>
    </View>
  );
}

function GroupCard({ g, onPress }: { g: GroupSummary; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Open group ${g.group}`}>
      <Card>
        <View className="flex-row items-center justify-between mb-1">
          <Text className="text-lg font-bold text-gray-900">{g.group}</Text>
          <View className="flex-row items-center gap-2">
            {g.hasData && g.status !== "-" && (
              <Pill label={g.isDraft ? "Draft" : g.status === "closed" ? "Closed" : "Open"} tone={g.status === "closed" ? "good" : g.isDraft ? "warn" : "neutral"} />
            )}
            <Ionicons name="chevron-forward" size={20} color="#6b7280" />
          </View>
        </View>
        {g.hasData ? (
          <View className="flex-row flex-wrap">
            <Stat label="Active clients" value={count(g.activeClients)} />
            <Stat label="Active borrowers" value={count(g.activeBorrowers)} />
            <Stat label="MCBU" value={amount(g.mcbu)} />
            <Stat label="CSF" value={amount(g.csf)} />
            <Stat label="Loan releases" value={amount(g.totalReleases)} />
            <Stat label="Loan balance" value={amount(g.totalLoanBalance)} />
          </View>
        ) : (
          <Text className="text-base text-gray-500">No clients yet</Text>
        )}
      </Card>
    </Pressable>
  );
}

export default function CollectionScreen() {
  const { user } = useAuth();
  const isBm = user?.role?.rep === 3;
  const mode = user?.transactionType ?? "daily";
  const [date, setDate] = useState<string | null>(null);
  const [loId, setLoId] = useState<string | null>(isBm ? null : user?._id ?? null);

  const systemDate = useQuery({ queryKey: ["system-date"], queryFn: async () => (await readThrough("system-date", getSystemDate)).value, staleTime: 5 * 60 * 1000 });
  const selectedDate = date ?? systemDate.data ?? null;

  const los = useQuery({
    queryKey: ["branch-los", user?.designatedBranch],
    queryFn: () => getBranchLos(user!.designatedBranch!),
    enabled: isBm && !!user?.designatedBranch,
  });
  const activeLoId = loId ?? (isBm ? los.data?.[0]?._id ?? null : null);

  const groups = useQuery({
    queryKey: ["lo-groups", activeLoId, mode],
    queryFn: async () => (await readThrough(`lo-groups:${activeLoId}:${mode}`, () => getLoGroups(activeLoId!, mode))).value,
    enabled: !!activeLoId,
  });
  const groupIds = useMemo(() => (groups.data ?? []).map((g) => g._id), [groups.data]);

  const summaries = useQuery({
    queryKey: ["group-summaries", groupIds, selectedDate, mode],
    queryFn: async () => (await readThrough(`summaries:${JSON.stringify(groupIds)}:${selectedDate}:${mode}`, () => getGroupSummaries({ groupIds, date: selectedDate!, systemDate: systemDate.data!, mode }))).value,
    enabled: groupIds.length > 0 && !!selectedDate && !!systemDate.data,
  });

  const error = systemDate.error ?? los.error ?? groups.error ?? summaries.error;
  const loading = systemDate.isLoading || los.isLoading || groups.isLoading || summaries.isLoading;
  const isToday = selectedDate === systemDate.data;
  const offline = useOffline();

  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerClassName="p-4 gap-3"
      refreshControl={<RefreshControl refreshing={summaries.isRefetching} onRefresh={() => { void summaries.refetch(); }} />}
    >
      <OfflineModeCard />
      <BranchOfflineLocks />
      <BranchConflicts />
      {offline.unsent > 0 || offline.online === false ? (
        <Pressable onPress={() => router.push("/(app)/outbox" as Href)} accessibilityRole="button" accessibilityLabel="Unsent entries">
          <Card className="border border-amber-300">
            <Text className="text-amber-900 text-base font-semibold">
              {offline.online === false ? "No signal. " : ""}
              {offline.unsent > 0 ? `${offline.unsent} unsent ${offline.unsent === 1 ? "entry" : "entries"}. Tap to see.` : "Entries will wait on this phone."}
            </Text>
          </Card>
        </Pressable>
      ) : null}
      {isBm && (los.data?.length ?? 0) > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          {los.data!.map((lo) => {
            const active = lo._id === activeLoId;
            return (
              <Pressable
                key={lo._id}
                onPress={() => setLoId(lo._id)}
                className={`px-4 min-h-[44px] justify-center rounded-full ${active ? "bg-brand-500" : "bg-white border border-gray-300"}`}
              >
                <Text className={`text-base font-semibold ${active ? "text-white" : "text-gray-800"}`}>
                  {lo.loNo ? `LO${lo.loNo} ` : ""}
                  {lo.lastName}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {!!selectedDate && (
        <View className="flex-row items-center justify-between bg-white rounded-2xl px-2">
          <Pressable onPress={() => setDate(shiftDate(selectedDate, -1))} className="p-3" accessibilityLabel="Previous day">
            <Ionicons name="chevron-back" size={24} color="#0c5bb8" />
          </Pressable>
          <Pressable onPress={() => setDate(null)} accessibilityLabel="Go to today">
            <Text className="text-lg font-semibold text-gray-900 text-center">
              {new Date(`${selectedDate}T00:00:00`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
            </Text>
            {!isToday && <Text className="text-sm text-brand-600 text-center">Tap for today</Text>}
          </Pressable>
          <Pressable
            onPress={() => !isToday && setDate(shiftDate(selectedDate, 1))}
            disabled={isToday}
            className={`p-3 ${isToday ? "opacity-30" : ""}`}
            accessibilityLabel="Next day"
          >
            <Ionicons name="chevron-forward" size={24} color="#0c5bb8" />
          </Pressable>
        </View>
      )}

      {error ? (
        <ErrorBanner message={getErrorMessage(error) === "Something went wrong. Please try again." ? (error as Error).message : getErrorMessage(error)} onRetry={() => summaries.refetch()} />
      ) : loading ? (
        <ListSkeleton />
      ) : (summaries.data?.length ?? 0) === 0 ? (
        <EmptyState message="No groups found for this Loan Officer." />
      ) : (
        summaries.data!.map((g) => (
          <GroupCard
            key={g.groupId}
            g={g}
            onPress={() => router.push({ pathname: "/(app)/group/[groupId]", params: { groupId: g.groupId, name: g.group, date: selectedDate!, mode } })}
          />
        ))
      )}
    </ScrollView>
  );
}
