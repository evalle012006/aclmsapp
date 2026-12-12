import { Text } from "@/components/AppText";
import { Banner, Field } from "@/components/FormFields";
import { BigButton, Card, Pill } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { queueSave } from "@/offline/outbox";
import { getSnap, putSnap } from "@/offline/snapshot";
import { api } from "@/services/api";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Stack } from "expo-router";
import moment from "moment";
import { useEffect, useState } from "react";
import { Alert, Image, Pressable, ScrollView, Switch, View } from "react-native";
import { v4 as uuidv4 } from "uuid";

// CI investigation without signal (web: PrepareForFieldModal + CIReviewPanel offline drafts).
// "Prepare for field" (needs signal) claims the pending applications and downloads them with
// the CI questions. Each decision is kept in the outbox and sent to lms /v2/laf/ci/offline-sync,
// which runs the same checks as the online CI (required questions, selfie for approval).

const APPS_KEY = "ci-apps";
const Q_KEY = "ci-questions";

interface CiQuestion { id: string; text?: string; question?: string; answerType?: "text" | "yesno"; required?: boolean }

async function selfie(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const r = await ImagePicker.launchCameraAsync({ cameraType: ImagePicker.CameraType.front, quality: 1 });
  if (r.canceled || !r.assets?.[0]) return null;
  const out = await ImageManipulator.manipulateAsync(r.assets[0].uri, [{ resize: { width: 900 } }], {
    compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true,
  });
  return out.base64 ? `data:image/jpeg;base64,${out.base64}` : null;
}

export default function OfflineCiScreen() {
  const { user } = useAuth();
  const [apps, setApps] = useState<any[]>([]);
  const [questions, setQuestions] = useState<CiQuestion[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const loadLocal = async () => {
    const a = await getSnap<any[]>(APPS_KEY);
    const q = await getSnap<CiQuestion[]>(Q_KEY);
    setApps(a?.value ?? []);
    setSavedAt(a?.savedAt ?? null);
    setQuestions(q?.value ?? []);
  };
  useEffect(() => {
    void loadLocal();
  }, []);

  const prepare = async () => {
    setBusy(true);
    try {
      const list = await api.get("/v2/laf/applications/list", { params: { status: "pending", limit: 100, offset: 0 } });
      if (!list.data?.success) throw new Error(list.data?.message ?? "Could not load applications.");
      const all: any[] = list.data.applications ?? [];
      const mine = all.filter((a) => !a.assignedTo || a.assignedTo === user?._id);
      if (mine.length) {
        const claim = await api.post("/v2/laf/applications/assign", { applicationIds: mine.map((a) => a._id), action: "claim" });
        if (!claim.data?.success) throw new Error(claim.data?.message ?? "Could not claim the applications.");
      }
      const sys = await api.get("/v2/settings/system");
      const qs: CiQuestion[] = Array.isArray(sys.data?.system?.ciQuestions) ? sys.data.system.ciQuestions : [];
      await putSnap(APPS_KEY, mine);
      await putSnap(Q_KEY, qs);
      await loadLocal();
      Alert.alert("Ready for field", `${mine.length} applications downloaded and assigned to you.`);
    } catch (e: any) {
      Alert.alert("Not downloaded", e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  if (open) {
    return <CiForm app={open} questions={questions} userId={user?._id ?? ""} onClose={(saved) => {
      if (saved) setDone(new Set(done).add(open._id));
      setOpen(null);
    }} />;
  }

  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerClassName="p-4 gap-3">
      <Stack.Screen options={{ title: "CI (offline)" }} />
      <Banner tone="info" title="CI without signal" text="Download your pending applications while you have signal. Decisions are kept on this phone and sent later." />
      <BigButton label="Prepare for field (download)" icon="cloud-download-outline" loading={busy} onPress={() => void prepare()} />
      {savedAt ? <Text className="text-gray-600 text-base">Downloaded {moment(savedAt).format("MMM D, h:mm A")}</Text> : null}
      {apps.map((a) => (
        <Pressable key={a._id} onPress={() => setOpen(a)} accessibilityRole="button">
          <Card>
            <View className="flex-row justify-between items-center">
              <Text className="text-gray-900 text-lg font-semibold flex-1">{a.lastName}, {a.firstName}</Text>
              {done.has(a._id) ? <Pill label="Saved on phone" tone="warn" /> : null}
            </View>
            <Text className="text-gray-600 text-base">{a.ciReferenceCode} · {a.addressBarangayDistrict ?? ""} {a.addressMunicipalityCity ?? ""}</Text>
          </Card>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function CiForm({ app, questions, userId, onClose }: { app: any; questions: CiQuestion[]; userId: string; onClose: (saved: boolean) => void }) {
  const [findings, setFindings] = useState("");
  const [businessVerified, setBusiness] = useState(false);
  const [addressVerified, setAddress] = useState(false);
  const [decision, setDecision] = useState<"approved" | "declined" | null>(null);
  const [declineReason, setReason] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<string | null>(null);

  // Same rules as lms validateCIPayload, checked here first so the outbox rarely gets a refusal.
  const check = (): string | null => {
    if (!decision) return "Choose Approve or Decline.";
    if (decision === "declined") return declineReason.trim() ? null : "A decline reason is required.";
    if (!businessVerified || !addressVerified) return "Business and address verification are required.";
    const missing = questions.filter((q) => q.required && !String(answers[q.id] ?? "").trim());
    if (missing.length) return `Answer the required questions: ${missing.map((q) => q.text ?? q.question).join("; ")}`;
    if (!photo) return "A selfie is required for approval.";
    return null;
  };

  const save = async () => {
    const err = check();
    if (err) return Alert.alert("Please fix this first", err);
    const id = uuidv4();
    const draft = {
      ciReferenceCode: app.ciReferenceCode, tempApplicationId: app._id, findings: findings.trim(),
      businessVerified, addressVerified, decision, declineReason: declineReason.trim(),
      selfieBase64: decision === "approved" ? photo : null,
      ciAnswers: questions.map((q) => ({ questionId: q.id, question: q.text ?? q.question, answer: String(answers[q.id] ?? "").trim() })),
      savedOfflineAt: Date.now(),
    };
    try {
      await queueSave({
        requestId: id, userId, kind: "ci", endpoint: "/v2/laf/ci/offline-sync", payload: { drafts: [draft] },
        label: `CI ${decision}: ${app.lastName}, ${app.firstName}`,
      });
      Alert.alert("Saved on this phone", "It will be sent when there is signal.");
      onClose(true);
    } catch (e: any) {
      Alert.alert("Not saved", e?.message ?? String(e));
    }
  };

  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerClassName="p-4 gap-3" keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: `${app.lastName}, ${app.firstName}` }} />
      <Card>
        <Text className="text-gray-700 text-base">{app.ciReferenceCode}</Text>
        <Text className="text-gray-700 text-base">{[app.addressStreetNo, app.addressBarangayDistrict, app.addressMunicipalityCity, app.addressProvince].filter(Boolean).join(", ")}</Text>
        <Text className="text-gray-700 text-base">Loan purpose: {app.loanPurpose ?? "-"}</Text>
      </Card>
      <Card>
        <View className="flex-row justify-between items-center min-h-[48px]"><Text className="text-base text-gray-900">Business verified</Text><Switch value={businessVerified} onValueChange={setBusiness} /></View>
        <View className="flex-row justify-between items-center min-h-[48px]"><Text className="text-base text-gray-900">Address verified</Text><Switch value={addressVerified} onValueChange={setAddress} /></View>
        <Field label="Findings" value={findings} onChangeText={setFindings} multiline />
      </Card>
      {questions.length ? (
        <Card>
          {questions.map((q) => q.answerType === "yesno" ? (
            <View key={q.id} className="mb-3">
              <Text className="text-gray-700 text-base font-semibold mb-1">{q.text ?? q.question}{q.required ? " *" : ""}</Text>
              <View className="flex-row gap-2">
                {["Yes", "No"].map((o) => (
                  <View key={o} className="flex-1"><BigButton label={o} variant={answers[q.id] === o ? undefined : "secondary"} onPress={() => setAnswers({ ...answers, [q.id]: o })} /></View>
                ))}
              </View>
            </View>
          ) : (
            <Field key={q.id} label={`${q.text ?? q.question}${q.required ? " *" : ""}`} value={answers[q.id]} onChangeText={(t) => setAnswers({ ...answers, [q.id]: t })} />
          ))}
        </Card>
      ) : null}
      <Card>
        <View className="flex-row gap-2 mb-3">
          <View className="flex-1"><BigButton label="Approve" variant={decision === "approved" ? undefined : "secondary"} onPress={() => setDecision("approved")} /></View>
          <View className="flex-1"><BigButton label="Decline" variant={decision === "declined" ? undefined : "secondary"} onPress={() => setDecision("declined")} /></View>
        </View>
        {decision === "declined" ? <Field label="Decline reason" value={declineReason} onChangeText={setReason} multiline /> : null}
        {decision === "approved" ? (
          <>
            <BigButton label={photo ? "Retake selfie" : "Take selfie at the client's place"} variant="secondary" icon="camera-outline" onPress={async () => { const p = await selfie(); if (p) setPhoto(p); }} />
            {photo ? <Image source={{ uri: photo }} style={{ width: 120, height: 120, marginTop: 8, borderRadius: 8 }} /> : null}
          </>
        ) : null}
      </Card>
      <BigButton label="Save on this phone" icon="save-outline" onPress={() => void save()} />
      <BigButton label="Back" variant="secondary" onPress={() => onClose(false)} />
    </ScrollView>
  );
}
