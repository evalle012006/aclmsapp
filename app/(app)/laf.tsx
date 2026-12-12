import { Text } from "@/components/AppText";
import { Banner, Select } from "@/components/FormFields";
import { LmsWebView } from "@/components/LmsWebView";
import { BigButton, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { api, getErrorMessage } from "@/services/api";
import * as Loans from "@/services/loans";
import { L } from "@/utils/loan-form";
import { router, Stack, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Share, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

// Public LAF (client loan application form). Same flow as the web Groups page: each group
// has a QR, valid for 7 days, that opens the public form /apply/<token>. The client scans it
// with their own phone, or fills it in on this phone ("Fill in on this phone"), which opens
// the web form itself, with its ID photos and face check, without the staff sign-in.
// The filled form then goes to CI investigation, as on the web.
const isValid = (g: any) => !!g?.qrToken && !!g?.qrExpiresAt && new Date(g.qrExpiresAt).getTime() > Date.now();

export default function LafScreen() {
  const { user } = useAuth();
  const rep = user?.role?.rep;
  const webBase = useMemo(() => String(api.defaults.baseURL ?? "").replace(/\/api\/?$/, ""), []);

  const [loList, setLoList] = useState<any[]>([]);
  const [lo, setLo] = useState<any | null>(null);
  const [groups, setGroups] = useState<any[] | null>(null);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [qr, setQr] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);

  async function loadGroups(loUser: any) {
    setGroups(null);
    setGroupId(null);
    setQr(null);
    try {
      const params = L.groupListParams({
        rep,
        currentUserId: user!._id,
        branchId: user!.designatedBranchId,
        loId: loUser._id,
        occurence: loUser.transactionType || "daily",
      });
      const res = await Loans.listGroups(params);
      if (!res.success) throw new Error(res.message ?? "Could not load the groups.");
      setGroups(L.mapGroupList(res.groups));
    } catch (e) {
      setError(getErrorMessage(e));
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (rep === 4) return loadGroups(user);
      if (rep === 3 && user?.designatedBranch) {
        try {
          const res = await Loans.listLoanOfficers(user.designatedBranch);
          if (cancelled) return;
          if (!res.success) throw new Error(res.message ?? "Could not load the loan officers.");
          setLoList(
            (res.users || [])
              .filter((u: any) => u.role?.rep === 4)
              .map((u: any) => ({ ...u, label: `LO ${u.loNo} - ${u.firstName} ${u.lastName}`, value: u._id }))
              .sort((a: any, b: any) => (a.loNo || 0) - (b.loNo || 0))
          );
        } catch (e) {
          if (!cancelled) setError(getErrorMessage(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const group = groups?.find((g) => g._id === groupId) ?? null;

  async function showQr(force: boolean) {
    if (!group) return;
    setError(null);
    if (!force && isValid(group)) {
      setQr({ qrToken: group.qrToken, qrExpiresAt: group.qrExpiresAt });
      return;
    }
    setBusy(true);
    try {
      const res = await Loans.generateGroupQr(group._id);
      if (!res.success) throw new Error(res.message ?? "Failed to generate QR.");
      setQr(res.qr);
      setGroups((gs) => (gs ?? []).map((g) => (g._id === group._id ? { ...g, ...res.qr } : g)));
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function newQr() {
    Alert.alert(
      "Make a new QR?",
      "The current QR for this group stops working, including printed copies.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Make new QR", style: "destructive", onPress: () => void showQr(true) },
      ]
    );
  }

  const url = qr ? `${webBase}/apply/${qr.qrToken}` : "";

  if (filling && qr) {
    return (
      <View className="flex-1 bg-white">
        <Stack.Screen options={{ title: "Client application" }} />
        <LmsWebView publicPage path={`/apply/${qr.qrToken}`} />
        <View className="p-3 bg-white border-t border-gray-200">
          <BigButton label="Close the form" icon="close" variant="secondary" onPress={() => setFilling(false)} />
        </View>
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ title: "Client application" }} />
      <Text className="text-gray-600 text-base">
        Show the group QR to the client, or let them fill in the form on this phone. The filled form goes to CI
        investigation.
      </Text>
      {rep === 4 ? (
        <BigButton label="New client, no signal (offline form)" icon="cloud-offline-outline" variant="secondary" onPress={() => router.push("/(app)/laf-offline" as Href)} />
      ) : null}
      {error ? <Banner tone="danger" title="Something went wrong" text={error} /> : null}

      {rep === 3 ? (
        <Select
          label="Loan officer"
          value={lo?._id ?? null}
          options={loList}
          onChange={(id) => {
            const u = loList.find((x) => x._id === id);
            setLo(u);
            if (u) void loadGroups(u);
          }}
        />
      ) : null}

      {rep === 4 || lo ? (
        groups === null ? (
          <ActivityIndicator color="#0f6fde" />
        ) : (
          <Select
            label="Group"
            value={groupId}
            options={groups}
            onChange={(id) => {
              setGroupId(id);
              setQr(null);
            }}
            placeholder={groups.length ? "Select a group" : "No groups"}
          />
        )
      ) : null}

      {group && !qr ? (
        <BigButton label={isValid(group) ? "Show QR" : "Generate QR"} icon="qr-code-outline" loading={busy} onPress={() => void showQr(false)} />
      ) : null}

      {qr ? (
        <Card>
          <View className="items-center py-2">
            <QRCode value={url} size={240} />
            <Text className="text-gray-900 text-lg font-bold mt-3">{group?.label}</Text>
            <Text className="text-gray-600 text-base">
              Valid until {new Date(qr.qrExpiresAt).toLocaleDateString()}
            </Text>
          </View>
          <View className="gap-2 mt-3">
            <BigButton label="Fill in on this phone" icon="create-outline" onPress={() => setFilling(true)} />
            <BigButton label="Share link" icon="share-outline" variant="secondary" onPress={() => void Share.share({ message: url })} />
            <BigButton label="Make a new QR" icon="refresh" variant="secondary" loading={busy} onPress={newQr} />
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}
