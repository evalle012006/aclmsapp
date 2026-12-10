import { Text } from "@/components/AppText";
import { Avatar } from "@/components/Avatar";
import { ListSkeleton } from "@/components/ListSkeleton";
import { ErrorBanner } from "@/components/StatusViews";
import { BigButton, Card, ProgressBar } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { getErrorMessage } from "@/services/api";
import { getSystemDate } from "@/services/collection";
import { getDashboardStatus, getDashboardSummary } from "@/services/dashboard";
import { peso } from "@/utils/format";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import moment from "moment";
import { Image, RefreshControl, ScrollView, View } from "react-native";

// Home: today's figures from the web dashboard, scoped by lms to the signed-in user.

const num = (n?: number | null) => (n ?? 0).toLocaleString("en-PH");
const pct = (part?: number, whole?: number) => (whole ? ((part ?? 0) / whole) * 100 : 0);

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="w-1/2 p-1">
      <View className="bg-gray-50 rounded-2xl p-3">
        <Text className="text-gray-600 text-sm">{label}</Text>
        <Text className="text-gray-900 text-xl font-bold" numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </View>
    </View>
  );
}

function Split({ label, value, total, color, money }: { label: string; value: number; total: number; color: string; money?: boolean }) {
  return (
    <View className="mt-3">
      <View className="flex-row justify-between mb-1">
        <Text className="text-gray-700 text-base">{label}</Text>
        <Text className="text-gray-900 text-base font-semibold">{money ? peso(value) : num(value)}</Text>
      </View>
      <ProgressBar value={pct(value, total)} color={color} />
    </View>
  );
}

export default function DashboardScreen() {
  const { user } = useAuth();
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ");

  const date = useQuery({ queryKey: ["system-date"], queryFn: getSystemDate });
  const summary = useQuery({
    queryKey: ["dashboard-summary", date.data],
    queryFn: () => getDashboardSummary(date.data!),
    enabled: !!date.data,
  });
  const status = useQuery({
    queryKey: ["dashboard-status", date.data],
    queryFn: () => getDashboardStatus(date.data!),
    enabled: !!date.data,
  });

  const s = summary.data ?? {};
  const active = s.activeClients ?? 0;
  const good = Math.max(0, active - (s.mispaymentPerson ?? 0) - (s.pastDuePerson ?? 0));
  const balance = s.totalLoanBalance ?? 0;
  const performing = Math.max(0, balance - (s.pastDueAmount ?? 0) - (s.excusedLoanBalance ?? 0));
  const error = date.error ?? summary.error;
  const refreshing = summary.isRefetching || status.isRefetching;

  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerClassName="p-4 gap-4"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void date.refetch();
            void summary.refetch();
            void status.refetch();
          }}
        />
      }
    >
      <Card>
        <View className="flex-row items-center gap-4">
          <Avatar photoKey={user?.profile} name={name} size={64} />
          <View className="flex-1">
            <Text className="text-gray-600 text-base">{greeting()},</Text>
            <Text className="text-gray-900 text-2xl font-bold" numberOfLines={1}>
              {user?.firstName ?? name}
            </Text>
            <Text className="text-gray-600 text-base" numberOfLines={1}>
              {[user?.role?.name ?? user?.position, user?.designatedBranch].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <Image source={require("../../../assets/images/logo.png")} style={{ width: 52, height: 52 }} resizeMode="contain" accessibilityLabel="AmberCash" />
        </View>
        {date.data ? (
          <Text className="text-gray-700 text-base mt-3 pt-3 border-t border-gray-100">LMS date: {moment(date.data).format("dddd, MMMM D, YYYY")}</Text>
        ) : null}
      </Card>

      {error ? (
        <ErrorBanner message={getErrorMessage(error)} onRetry={() => void summary.refetch()} />
      ) : summary.isLoading || date.isLoading ? (
        <ListSkeleton rows={3} />
      ) : (
        <>
          <Card>
            <Text className="text-gray-900 text-lg font-bold mb-2">Today</Text>
            <View className="flex-row flex-wrap -m-1">
              <Stat label="Collection" value={peso(s.loanCollectionDaily ?? 0)} />
              <Stat label="Release amount" value={peso(s.currentReleaseAmount ?? 0)} />
              <Stat label="Released (persons)" value={num((s.currentReleasePerson_New ?? 0) + (s.currentReleasePerson_Rel ?? 0))} />
              <Stat label="Prospect clients" value={num(status.data?.totalProspectClients)} />
            </View>
          </Card>

          <BigButton label="Open collection" icon="cash-outline" onPress={() => router.push("/(app)/(tabs)/collection")} />

          <Card>
            <Text className="text-gray-900 text-lg font-bold mb-2">Portfolio</Text>
            <View className="flex-row flex-wrap -m-1">
              <Stat label="Active clients" value={num(s.activeClients)} />
              <Stat label="Pending clients" value={num(s.pendingClients)} />
              <Stat label="MCBU" value={peso(s.mcbu ?? 0)} />
              <Stat label="CSF" value={peso(s.csf ?? 0)} />
              <Stat label="Total loan release" value={peso(s.totalLoanRelease ?? 0)} />
              <Stat label="Loan balance" value={peso(balance)} />
            </View>
          </Card>

          <Card>
            <Text className="text-gray-900 text-lg font-bold">Clients</Text>
            <Split label="Good" value={good} total={active} color="#16a34a" />
            <Split label="Mispayment" value={s.mispaymentPerson ?? 0} total={active} color="#d97706" />
            <Split label="Past due" value={s.pastDuePerson ?? 0} total={active} color="#dc2626" />
          </Card>

          <Card>
            <Text className="text-gray-900 text-lg font-bold">Loan balance</Text>
            <Split money label="Performing" value={performing} total={balance} color="#16a34a" />
            <Split money label="Past due" value={s.pastDueAmount ?? 0} total={balance} color="#dc2626" />
            <Split money label="Excused" value={s.excusedLoanBalance ?? 0} total={balance} color="#6b7280" />
          </Card>

          {status.data && (status.data.cashOnHand != null || status.data.bankBalance != null) ? (
            <Card>
              <Text className="text-gray-900 text-lg font-bold mb-2">Branch cash</Text>
              <View className="flex-row flex-wrap -m-1">
                <Stat label="Cash on hand" value={status.data.cashOnHand == null ? "N/A" : peso(status.data.cashOnHand)} />
                <Stat label="Bank balance" value={status.data.bankBalance == null ? "N/A" : peso(status.data.bankBalance)} />
              </View>
            </Card>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}
