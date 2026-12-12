import { Text } from "@/components/AppText";
import { Banner, Field, Select } from "@/components/FormFields";
import { BigButton, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { listOutbox, queueSave } from "@/offline/outbox";
import { readThrough } from "@/offline/snapshot";
import { getLafMembers, getLoGroups } from "@/services/collection";
import { classifyMember, EXISTING_REQUIRED, memberPayload, searchCached, type CachedClient, type FoundMember } from "@/utils/laf-existing";
import { Chips } from "@/components/FormFields";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { router, Stack } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Image, ScrollView, View } from "react-native";
import { v4 as uuidv4 } from "uuid";

// Native loan application (LAF) that works without signal: a NEW client (prospect) filled in
// on this phone. It is kept in the outbox and sent to lms /v2/laf/sync (the same endpoint as
// the web's offline LAF queue), then goes to CI like any LAF. The offlineId is the request id,
// so a resend never creates a second application. Existing members (reloan / pending) are
// found in the member list saved by "Prepare for field" (or loaded now if there is signal),
// same as the web's offline lookup. Face liveness is skipped offline, as on the web (it is
// captured at disbursement).

const ID_TYPES = [
  ["philsys", "PhilSys / National ID"], ["passport", "Passport"], ["drivers", "Driver's License"],
  ["sss", "SSS ID"], ["gsis", "GSIS ID"], ["philhealth", "PhilHealth ID"], ["voters", "Voter's ID"],
  ["postal", "Postal ID"], ["umid", "UMID"], ["tin", "TIN ID"], ["prc", "PRC ID"],
  ["senior", "Senior Citizen's ID"], ["pwd", "PWD ID"], ["barangay", "Barangay ID"],
].map(([value, label]) => ({ value, label }));

// The web caps its browser queue at 30; the app has room for more. Warn past this many.
const WARN_AT = 200;

const REQUIRED: [string, string][] = [
  ["firstName", "First name"], ["middleName", "Middle name"], ["lastName", "Last name"], ["birthdate", "Birthdate"],
  ["contactNumber", "Contact number"], ["addressStreetNo", "Street / House No."], ["addressBarangayDistrict", "Barangay"],
  ["addressMunicipalityCity", "Municipality / City"], ["addressProvince", "Province"], ["loanPurpose", "Loan purpose"],
  ["guarantorFirstName", "Guarantor first name"], ["guarantorLastName", "Guarantor last name"],
  ["guarantorRelationship", "Guarantor relationship"], ["guarantorContactNumber", "Guarantor contact"],
];

const validQr = (g: any) => !!g?.qrToken && !!g?.qrExpiresAt && new Date(g.qrExpiresAt).getTime() > Date.now();

async function takePhoto(selfie: boolean): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert("Camera", "Allow the camera to take the photo.");
    return null;
  }
  const r = await ImagePicker.launchCameraAsync({ cameraType: selfie ? ImagePicker.CameraType.front : ImagePicker.CameraType.back, quality: 1 });
  if (r.canceled || !r.assets?.[0]) return null;
  // Same idea as the web queue: compress before storing (keeps the phone and the upload small).
  const out = await ImageManipulator.manipulateAsync(r.assets[0].uri, [{ resize: { width: 1200 } }], {
    compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true,
  });
  return out.base64 ?? null;
}

export default function OfflineLafScreen() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<any[]>([]);
  const [fromPhone, setFromPhone] = useState(false);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<{ laf?: string; id?: string; selfie?: string }>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<"new" | "existing">("new");
  const [members, setMembers] = useState<CachedClient[] | null>(null);
  const [lookName, setLookName] = useState("");
  const [lookSlot, setLookSlot] = useState("");
  const [matches, setMatches] = useState<CachedClient[]>([]);
  const [member, setMember] = useState<FoundMember | null>(null);

  useEffect(() => {
    if (!user) return;
    const mode = user.transactionType ?? "daily";
    readThrough(`lo-groups:${user._id}:${mode}`, () => getLoGroups(user._id, mode))
      .then((s) => { setGroups(s.value); setFromPhone(s.fromPhone); })
      .catch(() => setGroups([]));
  }, [user]);

  const usable = useMemo(() => groups.filter(validQr), [groups]);
  const group = usable.find((g) => g._id === groupId);
  const set = (k: string) => (t: string) => setV((p) => ({ ...p, [k]: t }));

  useEffect(() => {
    setMembers(null); setMatches([]); setMember(null);
    if (!group || kind !== "existing") return;
    readThrough(`laf-members:${group._id}`, () => getLafMembers(group._id, group.qrToken))
      .then((s) => setMembers(s.value))
      .catch(() => setMembers([]));
  }, [group, kind]);

  const lookup = () => {
    setMember(null);
    if (!members?.length) return Alert.alert("No member list", "Use Prepare for field while online first.");
    const found = searchCached(members, lookName, lookSlot);
    if (!found.length) return Alert.alert("Not found", "Member not found in the saved list. Check the name or slot number.");
    setMatches(found);
    if (found.length === 1) pick(found[0]);
  };
  const pick = (c: CachedClient) => {
    const r = classifyMember(c);
    if ("error" in r) return Alert.alert("Cannot continue", r.error);
    setMember(r);
    setMatches([]);
  };

  const save = async () => {
    const e: Record<string, string> = {};
    const existing = kind === "existing";
    if (existing && !member) return Alert.alert("Member", "Find the member first.");
    for (const [k, label] of existing ? EXISTING_REQUIRED : REQUIRED) if (!String(v[k] ?? "").trim()) e[k] = `${label} is required`;
    if (!existing && v.birthdate && !/^\d{4}-\d{2}-\d{2}$/.test(v.birthdate)) e.birthdate = "Use YYYY-MM-DD";
    if (v.loanAmount && !(parseFloat(v.loanAmount) > 0)) e.loanAmount = "Enter an amount";
    setErrors(e);
    if (!group) return Alert.alert("Group", "Pick a group with a valid QR (generate one online first).");
    if (Object.keys(e).length) return Alert.alert("Please fix these first", Object.values(e).join("\n"));
    const needsId = !existing || !!member?.needsId;
    if (!photos.laf || (needsId && (!photos.id || !photos.selfie))) {
      return Alert.alert("Photos", needsId ? "Take all three photos: the LAF form, the ID, and the selfie with the ID." : "Take the photo of the LAF form.");
    }
    if (!user) return;
    setBusy(true);
    try {
      const queued = (await listOutbox(user._id, ["queued"])).filter((x) => x.kind === "laf").length;
      if (queued >= WARN_AT) Alert.alert("Many applications waiting", `${queued} applications are on this phone. Send them when you can.`);
      const offlineId = uuidv4();
      const payload = {
        qrToken: group.qrToken, offlineId, groupId: group._id, loId: group.loanOfficerId ?? user._id, branchId: group.branchId,
        clientType: "prospect",
        ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x).trim()])),
        loanAmount: parseFloat(v.loanAmount ?? "") || 0,
        governmentIdType: v.governmentIdType || null,
        ...(existing && member ? memberPayload(member) : {}),
        lafPhotoBase64: photos.laf, idPhotoBase64: photos.id, selfieBase64: photos.selfie,
        enteredAt: new Date().toISOString(),
      };
      await queueSave({
        requestId: offlineId, userId: user._id, kind: "laf", endpoint: "/v2/laf/sync", payload,
        groupId: group._id, label: `LAF${existing ? ` (${member!.clientType})` : ""}: ${String(existing ? member!.client.lastName : v.lastName).toUpperCase()}, ${String(existing ? member!.client.firstName : v.firstName).toUpperCase()} (${group.name})`,
      });
      Alert.alert("Saved on this phone", "It will be sent when there is signal, then goes to CI. Remember: the group's QR must still be valid when it is sent.", [
        { text: "OK", onPress: () => router.back() },
      ]);
    } catch (err: any) {
      Alert.alert("Not saved", err?.message ?? String(err));
    } finally {
      setBusy(false);
    }
  };

  const Photo = ({ k, label, selfie }: { k: "laf" | "id" | "selfie"; label: string; selfie?: boolean }) => (
    <View className="mb-3">
      <BigButton label={photos[k] ? `Retake: ${label}` : label} variant="secondary" icon="camera-outline"
        onPress={async () => { const b = await takePhoto(!!selfie); if (b) setPhotos((p) => ({ ...p, [k]: b })); }} />
      {photos[k] ? <Image source={{ uri: `data:image/jpeg;base64,${photos[k]}` }} style={{ width: 120, height: 90, marginTop: 8, borderRadius: 8 }} /> : null}
    </View>
  );

  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerClassName="p-4 gap-3" keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "New application (offline)" }} />
      <Banner tone="info" title="Works without signal" text="Saved on this phone and sent later. For existing members, use Prepare for field first so their list is on the phone." />
      {fromPhone ? <Text className="text-amber-800 text-base">Groups from the last download.</Text> : null}
      <Card>
        <Select label="Group" value={groupId} onChange={setGroupId}
          options={usable.map((g) => ({ value: g._id, label: g.name, hint: `QR valid until ${new Date(g.qrExpiresAt).toLocaleDateString()}` }))}
          placeholder={usable.length ? "Select a group" : "No group with a valid QR"} />
        <Chips options={[{ value: "new", label: "New client" }, { value: "existing", label: "Existing member" }]} value={kind} onChange={(x) => setKind(x as "new" | "existing")} />
      </Card>
      {kind === "existing" ? (
        <Card>
          {members === null && group ? <Text className="text-gray-600 text-base">Loading the member list...</Text> : null}
          <Field label="Last name" value={lookName} onChangeText={setLookName} autoCapitalize="characters" />
          <Field label="Slot No. (optional)" value={lookSlot} onChangeText={setLookSlot} keyboardType="number-pad" />
          <BigButton label="Find member" variant="secondary" icon="search-outline" onPress={lookup} />
          {matches.length > 1 ? (
            <Select label="Pick the member" value={null} onChange={(id) => pick(matches.find((c) => c._id === id)!)}
              options={matches.map((c) => ({ value: c._id, label: `${c.lastName}, ${c.firstName}`, hint: (c.loans ?? []).map((l) => `slot ${l.slotNo}`).join(", ") }))} />
          ) : null}
          {member ? (
            <Text className="text-gray-900 text-base font-semibold mt-2">
              {`${member.client.lastName}, ${member.client.firstName} · slot ${member.slotNo} · ${member.clientType === "reloan" ? "Reloan" : "Pending"}`}
            </Text>
          ) : null}
        </Card>
      ) : null}
      {kind === "new" ? (<>
      <Card>
        <Field label="First name" value={v.firstName} onChangeText={set("firstName")} error={errors.firstName} autoCapitalize="characters" />
        <Field label="Middle name" value={v.middleName} onChangeText={set("middleName")} error={errors.middleName} autoCapitalize="characters" />
        <Field label="Last name" value={v.lastName} onChangeText={set("lastName")} error={errors.lastName} autoCapitalize="characters" />
        <Field label="Birthdate (YYYY-MM-DD)" value={v.birthdate} onChangeText={set("birthdate")} error={errors.birthdate} keyboardType="numbers-and-punctuation" />
        <Field label="Contact number" value={v.contactNumber} onChangeText={set("contactNumber")} error={errors.contactNumber} keyboardType="phone-pad" />
      </Card>
      <Card>
        <Field label="Street / House No." value={v.addressStreetNo} onChangeText={set("addressStreetNo")} error={errors.addressStreetNo} />
        <Field label="Barangay" value={v.addressBarangayDistrict} onChangeText={set("addressBarangayDistrict")} error={errors.addressBarangayDistrict} />
        <Field label="Municipality / City" value={v.addressMunicipalityCity} onChangeText={set("addressMunicipalityCity")} error={errors.addressMunicipalityCity} />
        <Field label="Province" value={v.addressProvince} onChangeText={set("addressProvince")} error={errors.addressProvince} />
        <Field label="Zip code" value={v.addressZipCode} onChangeText={set("addressZipCode")} keyboardType="number-pad" />
        <Field label="Landmark" value={v.landmark} onChangeText={set("landmark")} />
      </Card>
      </>) : null}
      <Card>
        <Field label="Loan amount" value={v.loanAmount} onChangeText={set("loanAmount")} error={errors.loanAmount} keyboardType="decimal-pad" />
        <Field label="Loan purpose" value={v.loanPurpose} onChangeText={set("loanPurpose")} error={errors.loanPurpose} />
        <Field label="Guarantor first name" value={v.guarantorFirstName} onChangeText={set("guarantorFirstName")} error={errors.guarantorFirstName} autoCapitalize="characters" />
        <Field label="Guarantor last name" value={v.guarantorLastName} onChangeText={set("guarantorLastName")} error={errors.guarantorLastName} autoCapitalize="characters" />
        <Field label="Guarantor relationship" value={v.guarantorRelationship} onChangeText={set("guarantorRelationship")} error={errors.guarantorRelationship} />
        <Field label="Guarantor contact" value={v.guarantorContactNumber} onChangeText={set("guarantorContactNumber")} error={errors.guarantorContactNumber} keyboardType="phone-pad" />
      </Card>
      <Card>
        <Select label="Government ID type" value={v.governmentIdType ?? null} onChange={set("governmentIdType")} options={ID_TYPES} />
        <Field label="Government ID number" value={v.governmentIdNumber} onChangeText={set("governmentIdNumber")} />
        <Photo k="laf" label="Photo of the LAF form" />
        {kind === "new" || member?.needsId ? (<>
          <Photo k="id" label="Photo of the ID" />
          <Photo k="selfie" label="Selfie with the ID" selfie />
        </>) : null}
      </Card>
      <BigButton label="Save on this phone" icon="save-outline" loading={busy} onPress={() => void save()} />
    </ScrollView>
  );
}
