import { Text } from "@/components/AppText";
import { Avatar } from "@/components/Avatar";
import { Banner, Chips, Field, ReadOnly, Select, type Option } from "@/components/FormFields";
import { BigButton, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { queueSave } from "@/offline/outbox";
import { isNoAnswer } from "@/offline/snapshot";
import type { PendingUpload } from "@/offline/uploads";
import { File } from "expo-file-system";

import { getErrorMessage } from "@/services/api";
import * as Loans from "@/services/loans";
import { getLorSettings, SaveRefused, type LorSettings } from "@/services/lor";
import { peso } from "@/utils/format";
import { CLIENT_TYPES, L, releaseDays, resolveLoanCycle, resolveWeeklyScheduleType, type ClientType } from "@/utils/loan-form";
import { Ionicons } from "@expo/vector-icons";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { router, Stack } from "expo-router";
import moment from "moment";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, View } from "react-native";
import { v4 as uuidv4 } from "uuid";

class PhotoNoAnswer extends Error {
  constructor(public cause: unknown) { super("No answer during photo upload"); }
}
// (photo upload got no answer: offer to keep the application with its photos)

// Add Loan Application, as on the web (transactions/loan-applications/add). Same lists, same
// checks and the same saved loan: the checks and the payload come from lms's loan-engine.
// Balik (returning offset client): pick the client's OLD branch, LO and group, then the client
// from lms clients/list-offset-paginated (web: SelectClientPanel + OffsetClientTable). Cycle
// restarts per resolveLoanCycle, any slot 1-30, and a new CI is required on v2 branches.
// Edits open the web's own edit form (loan/edit/[loanId]).


type Values = {
  principalLoan: string;
  loanCycle: number;
  mcbu: string;
  pnNumber: string;
  dateOfRelease: string;
  ciName: string;
  guarantorFirstName: string;
  guarantorMiddleName: string;
  guarantorLastName: string;
  guarantorBirthDate: string;
  guarantorCivilStatus: string;
  guarantorBusiness: string;
  guarantorDailyIncome: string;
  guarantorAddress: string;
};

const EMPTY: Values = {
  principalLoan: "5000",
  loanCycle: 1,
  mcbu: "0",
  pnNumber: "",
  dateOfRelease: "",
  ciName: "",
  guarantorFirstName: "",
  guarantorMiddleName: "",
  guarantorLastName: "",
  guarantorBirthDate: "",
  guarantorCivilStatus: "",
  guarantorBusiness: "",
  guarantorDailyIncome: "",
  guarantorAddress: "",
};

const CIVIL = ["Single", "Married", "Widowed", "Separated"].map((v) => ({ value: v, label: v }));

export default function NewLoanScreen() {
  const { user } = useAuth();
  const rep = user?.role?.rep;

  const [settings, setSettings] = useState<LorSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [loList, setLoList] = useState<any[]>([]);
  const [selectedLo, setSelectedLo] = useState<string | null>(rep === 4 ? user!._id : null);
  const [groupOccurence, setGroupOccurence] = useState<string>(user?.transactionType || "daily");
  const [loWeeklyScheduleType, setLoWeeklyScheduleType] = useState<string>(rep === 4 ? (user as any)?.weeklyScheduleType || "standard" : "standard");
  const [loStatus, setLoStatus] = useState<string | null>(null);

  const [clientType, setClientType] = useState<ClientType>("pending");
  const [groupList, setGroupList] = useState<any[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [clientList, setClientList] = useState<any[] | null>(null);
  const [client, setClient] = useState<any | null>(null);
  // Balik
  const [branchList, setBranchList] = useState<any[]>([]);
  const [oldBranch, setOldBranch] = useState<string | null>(null);
  const [oldLoList, setOldLoList] = useState<any[]>([]);
  const [oldLo, setOldLo] = useState<string | null>(null);
  const [oldGroupList, setOldGroupList] = useState<any[]>([]);
  const [oldGroup, setOldGroup] = useState<string | null>(null);
  const [offsetList, setOffsetList] = useState<any[] | null>(null);
  const [offsetSearch, setOffsetSearch] = useState("");
  const [comakerList, setComakerList] = useState<any[]>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
  const [slotNo, setSlotNo] = useState<number | null>(null);
  const [slotReadOnly, setSlotReadOnly] = useState(false);
  const [groupLeader, setGroupLeader] = useState(false);
  const [ciStatus, setCiStatus] = useState<any | null>(null);
  const [ciChecking, setCiChecking] = useState(false);

  const [selectedCoMaker, setSelectedCoMaker] = useState<string | null>(null);
  const [coMakerReadOnly, setCoMakerReadOnly] = useState(false);
  const [coMakerChecking, setCoMakerChecking] = useState(false);
  const [coMakerPending, setCoMakerPending] = useState(false);
  const [coMakerPendingName, setCoMakerPendingName] = useState("");
  const pendingRestore = useRef<{ slotNo: any; coMakerId: any } | null>(null);

  const [dailyTerms, setDailyTerms] = useState(60);
  const [values, setValues] = useState<Values>(EMPTY);
  const [mcbuTouched, setMcbuTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [guarantorWarning, setGuarantorWarning] = useState<any | null>(null);
  const [guarantorPhoto, setGuarantorPhoto] = useState<string | null>(null);
  const [guarantorId, setGuarantorId] = useState<string | null>(null);
  // One id per loan: a resend of the same loan after a lost answer replays the first answer
  // instead of adding it twice. A changed loan gets a new id.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  const set = (patch: Partial<Values>) => setValues((v) => ({ ...v, ...patch }));

  const ts = settings?.transactionSettings;
  const currentDate = settings?.currentDate;
  const currentBranch = settings?.branch;
  const v2 = currentBranch?.clientFlowVersion === "v2";
  const groupObj = useMemo(() => groupList.find((g) => g._id === selectedGroup) ?? null, [groupList, selectedGroup]);
  const effectiveOccurence = groupObj?.occurence || groupOccurence;
  const effectiveScheduleType = effectiveOccurence === "weekly" ? resolveWeeklyScheduleType(groupObj, loWeeklyScheduleType) : null;

  const initialDateRelease = useMemo(
    () => (currentDate ? (L.initialDateOfRelease(currentDate, settings!.holidays) as string) : null),
    [currentDate, settings]
  );
  const range = useMemo(() => {
    if (!currentDate) return null;
    return L.dateOfReleaseRange({
      currentDate,
      holidays: settings!.holidays,
      clientFlowVersion: currentBranch?.clientFlowVersion,
      ciApprovedDate: ciStatus?.latestCI?.investigatedAt,
      groupOccurence,
    }) as { minDate: Date; maxDate: Date };
  }, [currentDate, settings, currentBranch, ciStatus, groupOccurence]);

  // ── first load ──────────────────────────────────────────────
  const load = useCallback(async () => {
    try {
      const s = await getLorSettings(user?.designatedBranchId);
      setSettings(s);
      if (rep === 3 && user?.designatedBranch) {
        const res = await Loans.listLoanOfficers(user.designatedBranch);
        if (res.success) {
          setLoList(
            (res.users || [])
              .filter((u: any) => u.role?.rep === 4)
              .map((u: any) => ({ ...u, label: `LO ${u.loNo} - ${u.firstName} ${u.lastName}`, value: u._id }))
              .sort((a: any, b: any) => (a.loNo || 0) - (b.loNo || 0))
          );
        }
      }
      if (rep === 4) await loadGroups(user!.transactionType || "daily", user!._id);
      if (user?.designatedBranchId) {
        const pn = await Loans.getLastPn(user.designatedBranchId, s.currentDate);
        if (pn.success) set({ pnNumber: L.nextPnNumber(pn, user.designatedBranch, s.currentDate) });
      }
    } catch (e) {
      setLoadError(getErrorMessage(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Load once on open; state is set after the network answers, not during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // LO status (web: "LO collection is ... — loan may release tomorrow")
  useEffect(() => {
    const lo = rep === 4 ? user?._id : selectedLo;
    if (!currentDate || !lo) return;
    Loans.getLoStatus(lo, currentDate)
      .then((r) => r.success && setLoStatus(r.status))
      .catch(() => {});
  }, [rep, user, selectedLo, currentDate]);

  // Default MCBU follows the group (add mode, not for group leaders, not once typed).
  const mcbuValue =
    groupLeader || mcbuTouched ? values.mcbu : String(L.defaultMcbu(effectiveOccurence, effectiveScheduleType, ts));

  // Loan terms follow the group (LoanFormPanel): weekly is fixed, daily is picked.
  const loanTerms = groupOccurence === "weekly" ? (effectiveScheduleType === "accelerated" ? 12 : 24) : dailyTerms;

  // Previous co-maker, once the co-maker list is in.
  useEffect(() => {
    const r = pendingRestore.current;
    if (!r || !comakerList.length) return;
    const entry = comakerList.find(
      (c) => (r.coMakerId && (c.clientId === r.coMakerId || c.value === r.coMakerId)) || (r.slotNo && String(c.slotNo) === String(r.slotNo))
    );
    if (entry) {
      setSelectedCoMaker(entry.value);
      if (clientType === "active" || clientType === "advance") setCoMakerReadOnly(true);
    } else {
      setCoMakerReadOnly(false);
      if (clientType === "active" || clientType === "advance") {
        Alert.alert("Co-maker", "Previous co-maker not found in this group. Please select a new co-maker.");
      }
    }
    pendingRestore.current = null;
  }, [comakerList, clientType]);

  // ── lists ───────────────────────────────────────────────────
  async function loadGroups(occurence: string, loId: string, mode?: "filter") {
    setBusy(true);
    try {
      const params = L.groupListParams({ rep, currentUserId: user!._id, branchId: user!.designatedBranchId, loId, occurence, mode });
      const res = await Loans.listGroups(params);
      if (res.success) setGroupList(L.mapGroupList(res.groups));
      else Alert.alert("Groups", res.message ?? "Could not load the groups.");
    } catch (e) {
      Alert.alert("Groups", getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadClients(status: ClientType, groupId: string) {
    setClientList(null);
    try {
      const res = await Loans.listClients(L.clientListParams(status, { rep, currentUserId: user!._id, groupId }));
      if (res.success) setClientList(L.mapClientList(status, res.clients));
      else {
        setClientList([]);
        Alert.alert("Clients", res.message ?? "Could not load the clients.");
      }
    } catch (e) {
      setClientList([]);
      Alert.alert("Clients", getErrorMessage(e));
    }
  }

  async function loadComakers(groupId: string, clientId: string | null) {
    const res = await Loans.listComakers(groupId, clientId).catch(() => ({ success: false }));
    setComakerList(L.mapComakerList(res.clients));
  }

  function resetClient() {
    setClient(null);
    setSelectedLoanId(null);
    setSlotNo(null);
    setSlotReadOnly(false);
    setCoMakerReadOnly(false);
    setSelectedCoMaker(null);
    setCiStatus(null);
    setGroupLeader(false);
    setGuarantorWarning(null);
    set({ ciName: "", guarantorFirstName: "", guarantorMiddleName: "", guarantorLastName: "", loanCycle: 1 });
  }

  // ── handlers (web: handleLoIdChange, handleGroupIdChange, ...) ──
  function onLo(value: string) {
    const u = loList.find((x) => x._id === value);
    setSelectedLo(value);
    setGroupOccurence(u?.transactionType || "daily");
    setLoWeeklyScheduleType(u?.weeklyScheduleType || "standard");
    setSelectedGroup(null);
    setClientList(null);
    resetClient();
    void loadGroups(u?.transactionType || "daily", value, clientType === "advance" || clientType === "active" ? "filter" : undefined);
  }

  function onClientType(value: ClientType) {
    setClientType(value);
    setClientList(null);
    resetClient();
    setOldBranch(null); setOldLo(null); setOldGroup(null); setOffsetList(null);
    if (value === "offset" && branchList.length === 0) {
      Loans.listBranches()
        .then((res) => setBranchList((res.branches ?? []).map((b: any) => ({ ...b, value: b._id, label: b.name })).sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)))))
        .catch((e) => Alert.alert("Branches", getErrorMessage(e)));
    }
    if (selectedGroup && value !== "offset") void loadClients(value, selectedGroup);
    const filter = value === "advance" || value === "active" ? "filter" : undefined;
    if (rep === 4) void loadGroups(user!.transactionType || "daily", user!._id, filter);
    else if (rep === 3 && selectedLo) void loadGroups(groupOccurence, selectedLo, filter);
  }

  function onGroup(value: string) {
    setSelectedGroup(value);
    const g = groupList.find((x) => x._id === value);
    if (g) {
      setGroupOccurence(g.occurence || "daily");
      const st = g.occurence === "weekly" ? resolveWeeklyScheduleType(g, loWeeklyScheduleType) : null;
      set({ mcbu: String(L.defaultMcbu(g.occurence, st, ts)) });
      setMcbuTouched(false);
    }
    resetClient();
    if (clientType !== "offset") void loadClients(clientType, value);
    if (currentDate) void loadComakers(value, null);
  }

  async function checkClientCI(clientId: string, isBalik = false) {
    setCiChecking(true);
    try {
      const res = await Loans.getLatestCi(clientId);
      if (res.success) {
        setCiStatus({ hasCI: res.hasCI, latestCI: res.latestCI, isBalik });
        // CI name from the approved CI investigation (v2).
        if (v2 && res.hasCI && res.latestCI?.picUserName) set({ ciName: res.latestCI.picUserName });
      }
    } catch {
      /* non-fatal, as on the web */
    } finally {
      setCiChecking(false);
    }
  }

  function onClient(c: any) {
    if (selectedGroup) void loadComakers(selectedGroup, c._id);
    setCiStatus(null);
    setClient(c);
    if (v2) void checkClientCI(c._id);
    setGroupLeader(!!c.groupLeader);
    const patch: Partial<Values> = {};
    // Guarantor from the client record when the form has none yet.
    const fromClient = L.guarantorFromClient(values, c);
    if (fromClient) Object.assign(patch, fromClient);
    if (c.groupLeader) {
      const gl = L.groupLeaderMcbu(groupOccurence, ts);
      if (gl != null) patch.mcbu = String(gl);
    }
    if (clientType === "active" || clientType === "advance") {
      const loan = c.loans?.[0];
      setSlotNo(loan?.slotNo ?? null);
      setSelectedLoanId(loan?._id ?? null);
      setSlotReadOnly(true);
      setCoMakerReadOnly(false);
      setSelectedCoMaker(null);
      if (loan?.coMaker || loan?.coMakerId) pendingRestore.current = { slotNo: loan.coMaker, coMakerId: loan.coMakerId };
      patch.loanCycle = resolveLoanCycle(c.loans);
      // Guarantor from the client's latest promoted LAF wins.
      Loans.getPromotedLafs(c._id)
        .then((res) => {
          if (!res.success) return;
          set(L.guarantorFromLaf(L.latestPromotedLaf(res.applications)));
        })
        .catch(() => {});
    } else {
      setSlotReadOnly(false);
      setCoMakerReadOnly(false);
    }
    set(patch);
  }

  // ── Balik (web: handleOldBranchIdChange / handleOldLoIdChange / handleOffsetClientSelect) ──
  function onOldBranch(value: string) {
    setOldBranch(value); setOldLo(null); setOldGroup(null); setOldLoList([]); setOldGroupList([]); setOffsetList(null);
    const b = branchList.find((x) => x._id === value);
    if (b) {
      Loans.listLoanOfficers(b.code)
        .then((res) => setOldLoList((res.users ?? []).filter((u: any) => u.role?.rep === 4)
          .map((u: any) => ({ ...u, value: u._id, label: `${u.firstName} ${u.lastName}` })).sort((a: any, b: any) => (a.loNo ?? 0) - (b.loNo ?? 0))))
        .catch((e) => Alert.alert("Loan officers", getErrorMessage(e)));
    }
  }
  function onOldLo(value: string) {
    const lo = oldLoList.find((x) => x._id === value);
    setOldLo(value); setOldGroup(null); setOldGroupList([]); setOffsetList(null);
    Loans.listGroups({ branchId: oldBranch, loId: value, occurence: lo?.transactionType || "daily", mode: "filter" })
      .then((res) => setOldGroupList(L.mapGroupList(res.groups)))
      .catch((e) => Alert.alert("Groups", getErrorMessage(e)));
  }
  function loadOffset(groupId: string, search = "") {
    setOffsetList(null);
    Loans.listOffsetClients({ branchId: oldBranch, loId: oldLo, groupId, search, limit: 50 })
      .then((res) => setOffsetList(res.success ? res.clients ?? [] : []))
      .catch((e) => { setOffsetList([]); Alert.alert("Balik clients", getErrorMessage(e)); });
  }
  function onOffsetClient(c: any) {
    if (selectedGroup) void loadComakers(selectedGroup, c._id);
    setClient(c);
    setCiStatus(null);
    setSlotReadOnly(false);
    setCoMakerReadOnly(false);
    // Balik restarts per its history (an offset resets to cycle 1).
    set({ loanCycle: resolveLoanCycle(c.loans), ciName: c.ciName || "" });
    // Balik clients always need a new CI on v2 branches.
    if (v2) void checkClientCI(c._id, true);
  }

  async function onCoMaker(value: string) {
    setSelectedCoMaker(value);
    if (value) {
      setCoMakerPending(false);
      setCoMakerPendingName("");
    }
    if (!value || !selectedGroup) return;
    setCoMakerChecking(true);
    try {
      const w = L.comakerWarning(await Loans.checkComaker(selectedGroup, value, client?._id ?? null));
      if (w?.block) {
        setSelectedCoMaker(null);
        Alert.alert("Co-maker", w.block);
      } else if (w?.warn) Alert.alert("Co-maker", w.warn);
    } catch {
      /* as on the web */
    } finally {
      setCoMakerChecking(false);
    }
  }

  async function onPnDone() {
    if (!values.pnNumber || !currentBranch || !currentDate) return;
    try {
      const res = await Loans.checkPn(currentBranch._id, values.pnNumber, currentDate);
      if (res.success && res.loans?.length > 0) {
        const pn = await Loans.getLastPn(user!.designatedBranchId!, currentDate);
        if (pn.success) set({ pnNumber: L.nextPnNumber(pn, user!.designatedBranch, currentDate) });
        Alert.alert("PN number", res.message);
      }
    } catch {
      /* the save re-checks */
    }
  }

  async function onGuarantorDone() {
    const firstName = values.guarantorFirstName.trim();
    const lastName = values.guarantorLastName.trim();
    if (!firstName || !lastName || !user?.designatedBranchId) return;
    try {
      const res = await Loans.checkGuarantor({
        branchId: user.designatedBranchId,
        guarantorFirstName: firstName,
        guarantorLastName: lastName,
        ...(client?._id ? { clientId: client._id } : {}),
      });
      if (res.success) setGuarantorWarning(res.count > 0 ? res : null);
    } catch {
      /* non-fatal */
    }
  }

  async function pickPhoto(which: "photo" | "id") {
    const camera = await ImagePicker.requestCameraPermissionsAsync();
    const result = camera.granted
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (result.canceled || !result.assets?.[0]) return;
    const a = result.assets[0];
    // Same size and quality as the web's compressImage (longest side 1600, JPEG 0.85).
    const scale = Math.min(1, 1600 / Math.max(a.width || 1600, a.height || 1600));
    const out = await ImageManipulator.manipulateAsync(
      a.uri,
      scale < 1 ? [{ resize: { width: Math.round((a.width || 1600) * scale) } }] : [],
      { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG }
    );
    if (which === "photo") setGuarantorPhoto(out.uri);
    else setGuarantorId(out.uri);
  }

  // ── save (web: handleSaveUpdate) ────────────────────────────
  async function save() {
    if (!settings || !user) return;
    const formValues = {
      ...values,
      principalLoan: Number(values.principalLoan),
      mcbu: Number(mcbuValue || 0),
      loanCycle: Number(values.loanCycle),
      groupId: selectedGroup,
      clientId: client?._id,
      slotNo,
      status: "pending",
      dateOfRelease: values.dateOfRelease,
      guarantorBirthDate: values.guarantorBirthDate || null,
      guarantorCivilStatus: values.guarantorCivilStatus || null,
      guarantorBusiness: values.guarantorBusiness || null,
      guarantorDailyIncome: values.guarantorDailyIncome || null,
      guarantorAddress: values.guarantorAddress || null,
    };
    const errs = L.loanFormErrors(formValues);
    setErrors(errs);
    if (Object.keys(errs).length) {
      Alert.alert("Check the form", Object.values(errs)[0] as string);
      return;
    }
    if (coMakerChecking) return;
    const built = L.buildNewLoan(formValues, {
      currentUser: user,
      currentDate: settings.currentDate,
      transactionSettings: ts,
      currentBranch,
      branchList,
      group: groupObj,
      selectedGroupId: selectedGroup,
      clientId: client?._id,
      clientType,
      fromCI: false,
      groupLeader,
      slotNo,
      loanTerms,
      loWeeklyScheduleType,
      initialDateRelease,
      ciStatus,
      ciApprovedDate: ciStatus?.latestCI?.investigatedAt,
      ciReferenceCode: ciStatus?.latestCI?.ciReferenceCode,
      coMakerPending,
      coMakerPendingName,
      selectedCoMaker,
      comakerList,
      client,
      selectedLoanId,
      hasGuarantorPhoto: !!guarantorPhoto,
      hasGuarantorId: !!guarantorId,
    });
    if (built.error) {
      Alert.alert("Not saved", built.error);
      return;
    }
    const payload = built.values;
    setBusy(true);
    // Photos need signal. With no answer during upload, the whole application (photos included)
    // can wait on the phone: the outbox uploads them first, then sends the save (offline/uploads).
    const keepWithPhotos = async (err: unknown) => {
      const requestId = attempt.current?.id ?? uuidv4();
      const uploads: PendingUpload[] = [];
      if (guarantorPhoto) uploads.push({ field: "guarantorPhotoKey", origin: "guarantor-photos", uuid: client?._id || `guarantor-${requestId}`, base64: await new File(guarantorPhoto).base64() });
      if (guarantorId) uploads.push({ field: "guarantorIdPhotoKey", origin: "guarantor-id-photos", uuid: client?._id || `guarantor-id-${requestId}`, base64: await new File(guarantorId).base64() });
      Alert.alert("No answer from LMS", `${getErrorMessage(err)}\n\nKeep the application and its photos on this phone? They will be sent when there is signal, and it will not be added twice.`, [
        { text: "Try again later", style: "cancel" },
        {
          text: "Keep on phone",
          onPress: () =>
            void queueSave({
              requestId, userId: user._id, kind: "loan", endpoint: "/v2/transactions/loans/save",
              payload: { ...payload, guarantorPhotoKey: null, guarantorIdPhotoKey: null, __uploads: uploads },
              groupId: payload.groupId, label: `New loan: ${payload.fullName ?? client?.fullName ?? ""} (with photos)`,
            })
              .then(() => Alert.alert("Kept on this phone", "It will be sent when there is signal.", [{ text: "OK", onPress: () => router.back() }]))
              .catch((e2) => Alert.alert("Could not keep it", e2?.message ?? String(e2))),
        },
      ]);
    };
    try {
      const uploadOrKeep = (uri: string, origin: string, uuid: string, msg: string) =>
        Loans.uploadPhoto(uri, origin, uuid).catch((e) => {
          throw isNoAnswer(e) ? new PhotoNoAnswer(e) : new SaveRefused(msg);
        });
      payload.guarantorPhotoKey = guarantorPhoto
        ? await uploadOrKeep(guarantorPhoto, "guarantor-photos", client?._id || `guarantor-${Date.now()}`, "Failed to upload guarantor photo. Please try again before saving.")
        : null;
      payload.guarantorIdPhotoKey = guarantorId
        ? await uploadOrKeep(guarantorId, "guarantor-id-photos", client?._id || `guarantor-id-${Date.now()}`, "Failed to upload guarantor ID. Please try again before saving.")
        : null;

      const { modifiedDate: _m, ...forKey } = payload;
      const key = JSON.stringify(forKey);
      if (!attempt.current || attempt.current.key !== key) attempt.current = { key, id: uuidv4() };
      const response = await Loans.saveLoan(payload, attempt.current.id);
      const notes: string[] = [];
      const loanId = response.loan?._id || response.loan?.data?._id || response._id;
      if (loanId && payload.guarantorFirstName && payload.guarantorLastName && !response.replayed) {
        try {
          const checkRes = await Loans.checkGuarantor({
            branchId: payload.branchId || user.designatedBranchId,
            guarantorFirstName: payload.guarantorFirstName,
            guarantorLastName: payload.guarantorLastName,
            excludeLoanId: loanId,
            clientId: client?._id || "",
          });
          const flag = L.guarantorFlagAction(checkRes, payload);
          if (flag) {
            await Loans.flagGuarantor(loanId);
            notes.push(flag.message);
          }
        } catch {
          /* as on the web */
        }
      }
      if (response.coMakerDuplicateWarning) {
        const names = (response.coMakerDuplicateLoans || []).map((l: any) => `${l.fullName} (Slot ${l.slotNo})`).join(", ");
        notes.push(`Loan saved but co-maker is already assigned to: ${names}. Admin review may be required.`);
      }
      if (response.processingFailed) {
        notes.push("Loan saved, but release-day processing did not complete. Please contact support before approving.");
      }
      Alert.alert("Loan application added", notes.join("\n\n") || "The loan application was successfully added.", [
        { text: "OK", onPress: () => router.back() },
      ]);
    } catch (e) {
      if (e instanceof PhotoNoAnswer) await keepWithPhotos(e.cause).catch((e2) => Alert.alert("Could not keep it", String(e2?.message ?? e2)));
      else if (e instanceof SaveRefused) Alert.alert("Not saved", e.message);
      else if (attempt.current) {
        // Photos (if any) are already uploaded, so the save itself can wait on the phone with
        // the same request id: still added once. The guarantor check runs on the web later.
        const id = attempt.current.id;
        Alert.alert(
          "No answer from LMS",
          `${getErrorMessage(e)}\n\nTap Save again when you have signal, or keep it on this phone and it will be sent automatically. Either way it will not be added twice.`,
          [
            { text: "Try again later", style: "cancel" },
            {
              text: "Keep on phone",
              onPress: () =>
                void queueSave({
                  requestId: id, userId: user._id, kind: "loan", endpoint: "/v2/transactions/loans/save", payload, triedOnline: true,
                  groupId: payload.groupId, label: `New loan: ${payload.fullName ?? client?.fullName ?? ""}`,
                })
                  .then(() => Alert.alert("Kept on this phone", "It will be sent when there is signal.", [{ text: "OK", onPress: () => router.back() }]))
                  .catch((err) => Alert.alert("Could not keep it", err?.message ?? String(err))),
            },
          ]
        );
      } else
        Alert.alert(
          "No answer from LMS",
          `${getErrorMessage(e)}\n\nCheck your signal (photos need signal to upload) and tap Save again.`
        );
    } finally {
      setBusy(false);
    }
  }

  // ── render ──────────────────────────────────────────────────
  if (loadError) {
    return (
      <View className="flex-1 bg-gray-50 p-4">
        <Banner tone="danger" title="Could not load" text={loadError} />
        <BigButton label="Try again" icon="refresh" onPress={() => {
          setLoadError(null);
          void load();
        }} />
      </View>
    );
  }
  if (!settings) {
    return (
      <View className="flex-1 bg-gray-50 items-center justify-center">
        <ActivityIndicator color="#0f6fde" size="large" />
      </View>
    );
  }

  const banner = L.ciBanner({ ciChecking, ciStatus, clientType, clientFlowVersion: currentBranch?.clientFlowVersion });
  const slots: Option[] = (
    L.slotOptions({ group: groupObj, offsetClient: clientType === "offset" ? client : null, clientType, slotNo, slotReadOnly, isEdit: false, fromCI: false }) as number[]
  ).map((s) => ({ value: s, label: `Slot ${s}` }));
  const days: Option[] = range
    ? releaseDays(range.minDate, range.maxDate).map((d) => ({ value: d, label: moment(d).format("ddd, MMM D, YYYY") }))
    : [];
  const dor = values.dateOfRelease && !moment(values.dateOfRelease).isBefore(currentDate, "day") ? values.dateOfRelease : initialDateRelease;
  const showMcbu = (groupOccurence === "weekly" && effectiveScheduleType === "standard") || groupLeader;
  const ciLocked = v2 && !!client?.ciName && values.ciName !== "";
  const principal = Number(values.principalLoan) || 0;
  const loanBalance = principal * (ts?.serviceChargeRate ?? 0);
  const termDays = groupOccurence === "weekly" ? (effectiveScheduleType === "accelerated" ? 12 : 24) : loanTerms;
  const perPayment = groupOccurence === "weekly" ? loanBalance / termDays : loanBalance / (loanTerms === 60 ? 60 : 100);

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: "New loan application" }} />
      <ScrollView className="flex-1 bg-gray-50" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        {banner ? <Banner tone={banner.tone} title={banner.title} text={banner.text} /> : null}

        <Card>
          <Text className="text-gray-900 text-xl font-bold mb-3">Client</Text>
          <Chips options={CLIENT_TYPES} value={clientType} onChange={onClientType} />
          {rep === 3 ? (
            <Select label="Loan Officer" value={selectedLo} options={loList} onChange={onLo} placeholder="Select Loan Officer" />
          ) : null}
          <Select
            label="Group"
            value={selectedGroup}
            options={groupList}
            onChange={onGroup}
            placeholder={rep === 3 && !selectedLo ? "Select a Loan Officer first" : "Select Group"}
            disabled={rep === 3 && !selectedLo}
            error={errors.groupId}
          />
          {client ? (
            <View>
              <View className="flex-row items-center gap-3 mb-3">
                <Avatar photoKey={client.profile} name={`${client.firstName} ${client.lastName}`} size={56} />
                <View className="flex-1">
                  <Text className="text-gray-900 text-lg font-bold">{`${client.lastName}, ${client.firstName} ${client.middleName || ""}`}</Text>
                  <Text className="text-gray-600 text-base">{client.contactNumber || ""}</Text>
                </View>
              </View>
              <ReadOnly label="Address" value={client.address} />
              <ReadOnly label="Birthdate" value={client.birthdate} />
              <Pressable onPress={resetClient} accessibilityRole="button" className="min-h-[48px] justify-center">
                <Text className="text-brand-600 text-base font-semibold">← Choose a different client</Text>
              </Pressable>
            </View>
          ) : clientType === "offset" ? (
            selectedGroup ? (
              <View>
                <Text className="text-gray-700 text-base mb-2">Find the client where their old loan was:</Text>
                <Select label="Old branch" value={oldBranch} options={branchList} onChange={onOldBranch} placeholder="Select branch" />
                {oldBranch ? <Select label="Old Loan Officer" value={oldLo} options={oldLoList} onChange={onOldLo} placeholder="Select Loan Officer" /> : null}
                {oldLo ? <Select label="Old group" value={oldGroup} options={oldGroupList} onChange={(v) => { setOldGroup(v); loadOffset(v); }} placeholder="Select group" /> : null}
                {oldGroup ? (
                  offsetList === null ? <ActivityIndicator color="#0f6fde" /> : (
                    <>
                      <Field label="Search name" value={offsetSearch} onChangeText={setOffsetSearch} onSubmitEditing={() => loadOffset(oldGroup, offsetSearch)} returnKeyType="search" />
                      <Select
                        label="Select Balik client"
                        value={null}
                        options={offsetList.map((c) => ({ value: c._id, label: `${c.lastName}, ${c.firstName}`, hint: c.groupName }))}
                        onChange={(id) => onOffsetClient(offsetList.find((c) => c._id === id))}
                        placeholder={offsetList.length ? `${offsetList.length} clients` : "No Balik clients found"}
                        error={errors.clientId}
                      />
                    </>
                  )
                ) : null}
              </View>
            ) : null
          ) : selectedGroup ? (
            clientList === null ? (
              <ActivityIndicator color="#0f6fde" />
            ) : (
              <Select
                label="Select client"
                value={null}
                options={clientList.map((c) => ({ value: c._id, label: c.label }))}
                onChange={(id) => onClient(clientList.find((c) => c._id === id))}
                placeholder={clientList.length ? `${clientList.length} clients` : "No clients for this group"}
                error={errors.clientId}
              />
            )
          ) : null}
        </Card>

        {client ? (
          <>
            <Card>
              <Text className="text-gray-900 text-xl font-bold mb-3">Slot and cycle</Text>
              {slotReadOnly ? (
                <ReadOnly label="Slot No." value={slotNo} />
              ) : (
                <Select label="Slot No." value={slotNo} options={slots} onChange={setSlotNo} placeholder="Select Slot" error={errors.slotNo} />
              )}
              <ReadOnly label="Loan cycle" value={values.loanCycle} />
              {coMakerReadOnly ? (
                <View className="mb-3">
                  <ReadOnly label="Co-maker" value={comakerList.find((c) => c.value === selectedCoMaker)?.label} />
                  <Text className="text-gray-500 text-sm">Previous co-maker found in this group.</Text>
                  <Pressable
                    onPress={() => {
                      setCoMakerReadOnly(false);
                      setSelectedCoMaker(null);
                    }}
                    accessibilityRole="button"
                    className="min-h-[48px] justify-center"
                  >
                    <Text className="text-brand-600 text-base font-semibold">Change</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <Select
                    label={coMakerChecking ? "Co-maker (checking...)" : "Co-maker"}
                    value={selectedCoMaker}
                    options={comakerList}
                    onChange={onCoMaker}
                    placeholder="Select Co-maker"
                    disabled={coMakerChecking}
                  />
                  {!selectedCoMaker && !coMakerChecking ? (
                    <View>
                      <View className="flex-row items-center justify-between min-h-[48px]">
                        <Text className="text-gray-700 text-base flex-1 pr-3">Co-maker not yet encoded, assign later</Text>
                        <Switch
                          value={coMakerPending}
                          onValueChange={(on) => {
                            setCoMakerPending(on);
                            if (!on) setCoMakerPendingName("");
                          }}
                          accessibilityLabel="Co-maker not yet encoded"
                        />
                      </View>
                      {coMakerPending ? (
                        <Field
                          label="Co-maker name (for reference)"
                          value={coMakerPendingName}
                          onChangeText={(t) => setCoMakerPendingName(t.toUpperCase())}
                          autoCapitalize="characters"
                        />
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
              {loStatus && loStatus !== "open" ? (
                <Banner tone="warning" title={`LO collection is ${loStatus}`} text="The loan may release tomorrow." />
              ) : null}
            </Card>

            <Card>
              <Text className="text-gray-900 text-xl font-bold mb-3">Loan details</Text>
              <Select label="Date of release" value={dor} options={days} onChange={(d) => set({ dateOfRelease: d })} />
              <Field
                label="Principal loan (₱)"
                value={values.principalLoan}
                onChangeText={(t) => set({ principalLoan: t.replace(/[^0-9]/g, "") })}
                keyboardType="number-pad"
                error={errors.principalLoan}
              />
              {groupOccurence === "weekly" ? (
                <ReadOnly label="Loan terms" value={`${loanTerms} weeks (${effectiveScheduleType === "accelerated" ? "Accelerated" : "Standard"})`} />
              ) : (
                <Select
                  label="Loan terms"
                  value={loanTerms}
                  options={[
                    { value: 60, label: "60 days" },
                    { value: 75, label: "75 days" },
                    { value: 100, label: "100 days" },
                  ]}
                  onChange={setDailyTerms}
                />
              )}
              {showMcbu ? (
                <Field
                  label="MCBU (₱)"
                  value={mcbuValue}
                  onChangeText={(t) => {
                    setMcbuTouched(true);
                    set({ mcbu: t.replace(/[^0-9.]/g, "") });
                  }}
                  keyboardType="decimal-pad"
                />
              ) : null}
              <Field
                label="Promissory note number"
                value={values.pnNumber}
                onChangeText={(t) => set({ pnNumber: t })}
                onEndEditing={() => void onPnDone()}
                autoCapitalize="characters"
              />
              <View className="rounded-2xl bg-brand-50 p-4">
                <Text className="text-gray-700 text-base">Loan balance: {peso(loanBalance)}</Text>
                <Text className="text-gray-700 text-base">
                  {groupOccurence === "weekly" ? "Weekly" : "Daily"} payment: {peso(perPayment)}
                </Text>
              </View>
            </Card>

            <Card>
              <Text className="text-gray-900 text-xl font-bold mb-3">Guarantor</Text>
              <Field
                label="First name"
                value={values.guarantorFirstName}
                onChangeText={(t) => {
                  set({ guarantorFirstName: t });
                  setGuarantorWarning(null);
                }}
                onEndEditing={() => void onGuarantorDone()}
                error={errors.guarantorFirstName}
              />
              <Field
                label="Last name"
                value={values.guarantorLastName}
                onChangeText={(t) => {
                  set({ guarantorLastName: t });
                  setGuarantorWarning(null);
                }}
                onEndEditing={() => void onGuarantorDone()}
                error={errors.guarantorLastName}
              />
              <Field label="Middle name" value={values.guarantorMiddleName} onChangeText={(t) => set({ guarantorMiddleName: t })} />
              <Field
                label="Birthdate (YYYY-MM-DD)"
                value={values.guarantorBirthDate}
                onChangeText={(t) => set({ guarantorBirthDate: t.replace(/[^0-9-]/g, "") })}
                keyboardType="numbers-and-punctuation"
                placeholder="YYYY-MM-DD"
              />
              <Select label="Civil status" value={values.guarantorCivilStatus || null} options={CIVIL} onChange={(c) => set({ guarantorCivilStatus: c })} />
              <Field label="Business / work" value={values.guarantorBusiness} onChangeText={(t) => set({ guarantorBusiness: t })} placeholder="e.g. Sari-sari store" />
              <Field
                label="Daily income (₱)"
                value={values.guarantorDailyIncome}
                onChangeText={(t) => set({ guarantorDailyIncome: t })}
                keyboardType="number-pad"
              />
              <Field label="Address" value={values.guarantorAddress} onChangeText={(t) => set({ guarantorAddress: t })} />
              {guarantorWarning ? (
                <Banner
                  tone="warning"
                  title={`Guarantor already on ${guarantorWarning.count} active/pending loan${guarantorWarning.count !== 1 ? "s" : ""} in this branch`}
                  text={
                    "This loan will be flagged for admin review and blocked from LDF approval until cleared.\n" +
                    (guarantorWarning.loans || [])
                      .slice(0, 3)
                      .map((l: any) => `• ${l.clientFullName} — ${l.groupName} Slot ${l.slotNo} (${l.status})`)
                      .join("\n")
                  }
                />
              ) : null}
              {v2 ? (
                <View className="gap-3">
                  <PhotoSlot label="Guarantor photo (required)" uri={guarantorPhoto} onPick={() => void pickPhoto("photo")} />
                  <PhotoSlot label="Guarantor valid ID (required)" uri={guarantorId} onPick={() => void pickPhoto("id")} />
                </View>
              ) : null}
            </Card>

            <Card>
              <Text className="text-gray-900 text-xl font-bold mb-3">CI information</Text>
              <Field label="CI name" value={values.ciName} onChangeText={(t) => set({ ciName: t })} editable={!ciLocked} error={errors.ciName} />
            </Card>

            <BigButton label="Save loan application" icon="save-outline" loading={busy} disabled={coMakerChecking} onPress={() => void save()} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PhotoSlot({ label, uri, onPick }: { label: string; uri: string | null; onPick: () => void }) {
  return (
    <View>
      <Text className="text-gray-700 text-base font-semibold mb-1">{label}</Text>
      <Pressable
        onPress={onPick}
        accessibilityRole="button"
        accessibilityLabel={uri ? `${label}: change` : `${label}: take photo`}
        className="rounded-2xl border-2 border-dashed border-gray-300 min-h-[96px] items-center justify-center overflow-hidden"
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: "100%", height: 160 }} resizeMode="contain" />
        ) : (
          <View className="items-center gap-1 p-4">
            <Ionicons name="camera-outline" size={30} color="#6b7280" />
            <Text className="text-gray-600 text-base">Take a photo</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}
