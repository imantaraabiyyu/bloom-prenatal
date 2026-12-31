"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabaseClient } from "@/lib/supabaseClient";
import AppNav from "@/components/AppNav";
import { useMember } from "@/lib/useMember";
import ConfirmButton from "@/components/ConfirmButton";
import HelpTip from "@/components/HelpTip";
import ChartFrame from "@/components/ChartFrame";
import { formatSigned } from "@/lib/chart";
import { Home, Star, AlertTriangle, Scale, Target, Users, Copy, RefreshCw, UserRound, LayoutGrid, Briefcase, HeartPulse, Baby, Lock, Trash2, UserMinus } from "lucide-react";
import { DEFAULT_PROFILE_TAB, profileTabsFor, resolveProfileTab, lockedTabHint } from "@/lib/profileTabs";
import {
  todayISO, ALL_TRACKED_NUTRIENTS,
  resolveEffectiveGoals, collectKnownExtraNutrientSlugs, slugifyNutrientLabel,
  buildGoalSeedRows, goalRowsToReseed,
} from "@/lib/nutrition";
import { nutritionContextFor } from "@/lib/akg";
import {
  ROLE_LABEL, MENU_ITEMS, ALWAYS_ON, NUTRITION_MODES, MODE_LABEL,
  effectiveMode, defaultMenuForRole, familyErrorMessage,
} from "@/lib/family";
import { CAREER_KINDS, CAREER_KIND_LABEL } from "@/lib/career";
import {
  computeHPL, computeHPHTFromHPL, computeGestationalAge, formatGestationalAge, trimesterForDate,
  gestationalProgressPct, formatDateID, FULL_TERM_WEEKS,
} from "@/lib/pregnancy";
import {
  computeBMI, bmiCategory, BMI_CATEGORY_META, TOTAL_GAIN_RANGE_KG,
  expectedGainRangeAtWeek, gainStatusForWeek, GAIN_STATUS_META, computeMonthlyGain,
} from "@/lib/weight";
import { isPushSupported, getPushState, subscribeToPush, unsubscribeFromPush } from "@/lib/push";
import { writePromptPrefs } from "@/lib/notifPrompt";

const GENDER_META = {
  boy: { label: "Laki-laki", color: "#7FA9C7" },
  girl: { label: "Perempuan", color: "#C97B63" },
  unisex: { label: "Unisex", color: "#8FAE8B" },
};

const FILTERS = [
  { key: "all", label: "Semua" },
  { key: "favorite", label: "Favorit" },
  { key: "boy", label: "Laki-laki" },
  { key: "girl", label: "Perempuan" },
  { key: "unisex", label: "Unisex" },
];

const TAB_ICONS = { akun: UserRound, dashboard: Home, kehamilan: Baby, karier: Briefcase };

// Freehand-entry sentinel for the custom picker; slugify never produces it
const CUSTOM_FREE_TEXT = "__custom__";

// prenatal = trimester from HPHT; breastfeeding/regular = AKG 2019 context
function contextFor(profile, role) {
  const mode = effectiveMode(role, profile?.nutrition_mode);
  const today = todayISO();
  if (mode === "prenatal") return trimesterForDate(profile?.hpht || null, today);
  return nutritionContextFor({ ...(profile || {}), nutrition_mode: mode }, role, today);
}

export default function ProfilePage() {
  const router = useRouter();
  const member = useMember();
  const supabase = useMemo(() => {
    try { return getSupabaseClient(); } catch (e) { return null; }
  }, []);

  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // ---- family + per-member settings (role, mode, about me, menu, career) ----
  const [role, setRole] = useState(null);
  const [profileRow, setProfileRow] = useState(null);
  const [roster, setRoster] = useState([]);
  const [familyError, setFamilyError] = useState("");
  const [codeCopied, setCodeCopied] = useState(false);
  const [aboutDraft, setAboutDraft] = useState({ birth_date: "", sex: "" });
  const [aboutSaving, setAboutSaving] = useState(false);
  const [aboutMsg, setAboutMsg] = useState("");
  const [modeDraft, setModeDraft] = useState("prenatal");
  const [lactationDraft, setLactationDraft] = useState("");
  const [modeSaving, setModeSaving] = useState(false);
  const [modeError, setModeError] = useState("");
  const [menuDraft, setMenuDraft] = useState({});
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuMsg, setMenuMsg] = useState("");
  const [careerDraft, setCareerDraft] = useState({ focus: "", kinds: [], locations: "", cv_summary: "" });
  const [careerSaving, setCareerSaving] = useState(false);
  const [careerMsg, setCareerMsg] = useState("");

  // HPHT drives usia kehamilan/HPL; entered directly or derived from HPL
  const [hpht, setHpht] = useState(null);
  const [hphtEditing, setHphtEditing] = useState(false);
  const [hphtInputMode, setHphtInputMode] = useState("hpht"); // "hpht" | "hpl"
  const [hphtDraft, setHphtDraft] = useState("");
  const [hphtSaving, setHphtSaving] = useState(false);
  const [hphtError, setHphtError] = useState("");

  // nama ibu — used to greet her in Web Push notifications
  const [name, setName] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState("");

  // optional; lib/weight.js uses them for BMI + IOM weight-gain targets
  const [prePregWeightKg, setPrePregWeightKg] = useState(null);
  const [heightCm, setHeightCm] = useState(null);
  const [bioDraftWeight, setBioDraftWeight] = useState("");
  const [bioDraftHeight, setBioDraftHeight] = useState("");
  const [bioSaving, setBioSaving] = useState(false);
  const [bioError, setBioError] = useState("");

  const [weightLogs, setWeightLogs] = useState([]); // sorted ascending by date
  const [weightFormOpen, setWeightFormOpen] = useState(false);
  const [weightDraft, setWeightDraft] = useState("");
  const [weightFormDate, setWeightFormDate] = useState(todayISO());
  const [weightDateOpen, setWeightDateOpen] = useState(false); // de-emphasized date field, closed by default
  const [weightSaving, setWeightSaving] = useState(false);
  const [weightError, setWeightError] = useState("");

  const [pushSupported, setPushSupported] = useState(true); // asumsi optimis sampai dicek di client
  const [pushPermission, setPushPermission] = useState("default");
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState("");

  // calon nama bayi
  const [names, setNames] = useState([]);
  const [filter, setFilter] = useState("all");
  const [formName, setFormName] = useState("");
  const [formGender, setFormGender] = useState("");
  const [formNote, setFormNote] = useState("");
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // konfigurasi nutrisi (nutrient_goals): fixed + custom targets/limits
  const [goalRows, setGoalRows] = useState([]);
  const [knownExtraSlugs, setKnownExtraSlugs] = useState([]); // [{slug,label,unit}], seluruh riwayat
  const [goalDrafts, setGoalDrafts] = useState({});
  const [goalSaving, setGoalSaving] = useState({});
  const [goalErrors, setGoalErrors] = useState({});

  // tambah nutrisi kustom
  const [customPickSlug, setCustomPickSlug] = useState(CUSTOM_FREE_TEXT);
  const [customLabel, setCustomLabel] = useState("");
  const [customUnit, setCustomUnit] = useState("");
  const [customGoalType, setCustomGoalType] = useState("max");
  const [customTargetValue, setCustomTargetValue] = useState("");
  const [customSaving, setCustomSaving] = useState(false);
  const [customError, setCustomError] = useState("");

  const [activeTab, setActiveTab] = useState(DEFAULT_PROFILE_TAB);
  const [lockedNotice, setLockedNotice] = useState(null); // locked tab the member tried to open
  const tabsAnchorRef = useRef(null);

  useEffect(() => {
    if (!supabase) { router.replace("/login"); return; }
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) { router.replace("/login"); return; }
      const u = sessionData.session.user;
      setUser(u);

      let { data: profile } = await supabase.from("profiles").select("*").eq("user_id", u.id).maybeSingle();
      if (!profile) {
        const { data: created } = await supabase.from("profiles").insert({ user_id: u.id }).select().maybeSingle();
        profile = created;
      }
      setHpht(profile?.hpht || null);
      setName(profile?.name || "");
      setNameDraft(profile?.name || "");
      setPrePregWeightKg(profile?.pre_pregnancy_weight_kg ?? null);
      setHeightCm(profile?.height_cm ?? null);
      setBioDraftWeight(profile?.pre_pregnancy_weight_kg != null ? String(profile.pre_pregnancy_weight_kg) : "");
      setBioDraftHeight(profile?.height_cm != null ? String(profile.height_cm) : "");

      const { data: membership } = await supabase.from("family_members").select("role").eq("user_id", u.id).maybeSingle();
      const myRole = membership?.role || null;
      setRole(myRole);
      setProfileRow(profile || null);
      setAboutDraft({ birth_date: profile?.birth_date || "", sex: myRole === "mom" ? "female" : profile?.sex || "" });
      setModeDraft(effectiveMode(myRole, profile?.nutrition_mode));
      setLactationDraft(profile?.lactation_start || "");
      setMenuDraft({ ...defaultMenuForRole(myRole), ...(profile?.menu_prefs || {}) });
      const cp = profile?.career_prefs || {};
      setCareerDraft({ focus: cp.focus || "", kinds: Array.isArray(cp.kinds) ? cp.kinds : [], locations: cp.locations || "", cv_summary: cp.cv_summary || "" });
      const { data: rosterRows } = await supabase.rpc("get_family_roster");
      setRoster(rosterRows || []);

      const { data: nameRows } = await supabase
        .from("baby_names")
        .select("*")
        .eq("user_id", u.id)
        .order("is_favorite", { ascending: false })
        .order("name", { ascending: true });
      setNames(nameRows || []);

      const { data: weightRows } = await supabase
        .from("weight_logs")
        .select("*")
        .eq("user_id", u.id)
        .order("date", { ascending: true });
      setWeightLogs(weightRows || []);

      // Seed fixed goals from mode defaults; ignoreDuplicates avoids a 409 on overlapping loads
      let { data: goalRowsData } = await supabase.from("nutrient_goals").select("*").eq("user_id", u.id);
      const hasAnyFixedGoal = (goalRowsData || []).some((g) => ALL_TRACKED_NUTRIENTS.includes(g.nutrient_key));
      if (!hasAnyFixedGoal) {
        const seedCtx = contextFor(profile, myRole);
        await supabase.from("nutrient_goals")
          .upsert(buildGoalSeedRows(u.id, seedCtx), { onConflict: "user_id,nutrient_key", ignoreDuplicates: true });
        ({ data: goalRowsData } = await supabase.from("nutrient_goals").select("*").eq("user_id", u.id));
      }
      setGoalRows(goalRowsData || []);

      // Every custom extra_nutrients slug ever logged, offered as add-candidates below
      const [{ data: mealExtraRows }, { data: vitExtraRows }] = await Promise.all([
        supabase.from("meals").select("extra_nutrients").eq("user_id", u.id),
        supabase.from("vitamins").select("extra_nutrients").eq("user_id", u.id),
      ]);
      setKnownExtraSlugs(collectKnownExtraNutrientSlugs([...(mealExtraRows || []), ...(vitExtraRows || [])]));

      setLoading(false);
    })();
  }, [supabase, router]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  // Client-only: Notification/PushManager don't exist during SSR
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supported = isPushSupported();
      setPushSupported(supported);
      if (!supported) return;
      const state = await getPushState();
      if (cancelled) return;
      setPushPermission(state.permission);
      setPushSubscribed(state.subscribed);
    })();
    return () => { cancelled = true; };
  }, []);

  // ---------------- keluarga ----------------
  async function refreshRoster() {
    const { data } = await supabase.rpc("get_family_roster");
    setRoster(data || []);
  }

  async function copyInviteCode() {
    try {
      await navigator.clipboard.writeText(member.family?.invite_code || "");
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2000);
    } catch (e) { /* clipboard blocked — the code is visible to copy by hand */ }
  }

  async function regenerateCode() {
    setFamilyError("");
    const { error } = await supabase.rpc("regenerate_invite_code");
    if (error) { setFamilyError(familyErrorMessage(error)); return; }
    member.reload();
  }

  async function removeMember(userId) {
    setFamilyError("");
    const { error } = await supabase.rpc("remove_family_member", { p_user_id: userId });
    if (error) { setFamilyError(familyErrorMessage(error)); return; }
    refreshRoster();
  }

  async function leaveFamily() {
    setFamilyError("");
    const { error } = await supabase.rpc("leave_family");
    if (error) { setFamilyError(familyErrorMessage(error)); return; }
    router.replace("/onboarding");
  }

  // Re-seeds fixed goals after a context change (see goalRowsToReseed)
  async function reseedGoals(oldProfile, newProfile, opts) {
    const rows = goalRowsToReseed(user.id, goalRows, contextFor(oldProfile, role), contextFor(newProfile, role), opts);
    if (rows.length > 0) {
      const { error } = await supabase.from("nutrient_goals").upsert(rows, { onConflict: "user_id,nutrient_key" });
      if (error) throw error;
    }
    const { data } = await supabase.from("nutrient_goals").select("*").eq("user_id", user.id);
    setGoalRows(data || []);
    setGoalDrafts({});
    return rows.length;
  }

  // ---------------- tentang aku (tanggal lahir + jenis kelamin) ----------------
  async function saveAbout() {
    setAboutMsg("");
    const patch = { birth_date: aboutDraft.birth_date || null, sex: role === "mom" ? "female" : aboutDraft.sex || null };
    if (patch.birth_date && patch.birth_date > todayISO()) { setAboutMsg("Tanggal lahir tidak boleh di masa depan."); return; }
    setAboutSaving(true);
    const { error } = await supabase.from("profiles").update(patch).eq("user_id", user.id);
    if (error) { setAboutSaving(false); setAboutMsg(error.message); return; }
    const next = { ...profileRow, ...patch };
    try {
      // Only targets still at the old AKG default follow; member-set numbers are kept
      const changed = isPrenatal ? 0 : await reseedGoals(profileRow, next, { onlyUnedited: true });
      setAboutMsg(changed > 0 ? `Tersimpan — ${changed} target gizi disesuaikan dengan AKG usiamu.` : "Tersimpan.");
    } catch (e) { setAboutMsg(e.message); }
    setProfileRow(next);
    setAboutSaving(false);
  }

  // ---------------- mode pelacak gizi (Ibu) ----------------
  async function saveMode() {
    setModeError("");
    const patch = { nutrition_mode: modeDraft, lactation_start: modeDraft === "lactation" ? (lactationDraft || null) : profileRow?.lactation_start || null };
    setModeSaving(true);
    const { error } = await supabase.from("profiles").update(patch).eq("user_id", user.id);
    if (error) { setModeSaving(false); setModeError(familyErrorMessage(error)); return; }
    const next = { ...profileRow, ...patch };
    try { await reseedGoals({ ...profileRow, hpht }, { ...next, hpht }); } catch (e) { setModeError(e.message); }
    setProfileRow(next);
    setModeSaving(false);
    member.reload();
  }

  // ---------------- menu ----------------
  async function saveMenu() {
    setMenuMsg("");
    setMenuSaving(true);
    const prefs = {};
    MENU_ITEMS.forEach((m) => { if (!ALWAYS_ON.has(m.key)) prefs[m.key] = !!menuDraft[m.key]; });
    const { error } = await supabase.from("profiles").update({ menu_prefs: prefs }).eq("user_id", user.id);
    setMenuSaving(false);
    if (error) { setMenuMsg(error.message); return; }
    setMenuMsg("Tersimpan.");
    member.reload();
  }

  // ---------------- preferensi karier ----------------
  async function saveCareer() {
    setCareerMsg("");
    setCareerSaving(true);
    const prefs = {
      focus: careerDraft.focus.trim().slice(0, 500),
      kinds: careerDraft.kinds.filter((k) => CAREER_KINDS.includes(k)),
      locations: careerDraft.locations.trim().slice(0, 200),
      cv_summary: careerDraft.cv_summary.trim().slice(0, 2000),
    };
    const { error } = await supabase.from("profiles").update({ career_prefs: prefs }).eq("user_id", user.id);
    setCareerSaving(false);
    setCareerMsg(error ? error.message : "Tersimpan. Pencarian harian berikutnya memakai preferensi ini.");
  }

  // ---------------- nama ----------------
  async function saveName() {
    setNameError("");
    const trimmed = nameDraft.trim();
    setNameSaving(true);
    const { error } = await supabase.from("profiles").upsert({ user_id: user.id, name: trimmed || null }, { onConflict: "user_id" });
    setNameSaving(false);
    if (error) { setNameError(error.message); return; }
    setName(trimmed);
  }

  // ---------------- berat & tinggi badan sebelum hamil ----------------
  async function saveBio() {
    setBioError("");
    const w = parseFloat(bioDraftWeight);
    const h = parseFloat(bioDraftHeight);
    if (bioDraftWeight.trim() && (isNaN(w) || w <= 0)) { setBioError("Berat badan tidak valid."); return; }
    if (bioDraftHeight.trim() && (isNaN(h) || h <= 0)) { setBioError("Tinggi badan tidak valid."); return; }
    setBioSaving(true);
    const nextWeight = bioDraftWeight.trim() ? w : null;
    const nextHeight = bioDraftHeight.trim() ? h : null;
    const { error } = await supabase.from("profiles").upsert(
      { user_id: user.id, pre_pregnancy_weight_kg: nextWeight, height_cm: nextHeight },
      { onConflict: "user_id" }
    );
    setBioSaving(false);
    if (error) { setBioError(error.message); return; }
    setPrePregWeightKg(nextWeight);
    setHeightCm(nextHeight);
  }

  // ---------------- berat badan (weight_logs) ----------------
  function openWeightForm() {
    setWeightFormOpen(true);
    setWeightDraft("");
    setWeightFormDate(todayISO());
    setWeightDateOpen(false);
    setWeightError("");
  }

  function closeWeightForm() {
    setWeightFormOpen(false);
    setWeightError("");
  }

  // Upsert on (user_id, date): re-logging a date overwrites it
  async function handleSaveWeight() {
    setWeightError("");
    const kg = parseFloat(weightDraft);
    if (!kg || kg <= 0) { setWeightError("Masukkan berat badan (kg) yang valid."); return; }
    if (!weightFormDate) { setWeightError("Pilih tanggal untuk catatan ini."); return; }
    setWeightSaving(true);
    const { data, error } = await supabase
      .from("weight_logs")
      .upsert({ user_id: user.id, date: weightFormDate, weight_kg: kg }, { onConflict: "user_id,date" })
      .select()
      .maybeSingle();
    setWeightSaving(false);
    if (error) { setWeightError(error.message); return; }
    setWeightLogs((prev) => [...prev.filter((w) => w.date !== weightFormDate), data].sort((a, b) => a.date.localeCompare(b.date)));
    setWeightFormOpen(false);
  }

  async function handleDeleteWeight(id) {
    setWeightLogs((prev) => prev.filter((w) => w.id !== id));
    await supabase.from("weight_logs").delete().eq("id", id);
  }

  // ---------------- notifikasi push ----------------
  async function handleEnablePush() {
    setPushError("");
    setPushBusy(true);
    try {
      await subscribeToPush();
      writePromptPrefs({ optedOut: false, neverAsk: false, snoozeUntil: 0 });
      setPushSubscribed(true);
      setPushPermission("granted");
    } catch (e) {
      setPushError(e.message);
      // permission may be "denied" even though subscribe threw, so re-read it
      if (typeof Notification !== "undefined") setPushPermission(Notification.permission);
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisablePush() {
    setPushError("");
    setPushBusy(true);
    // Set first so the silent resubscribe never undoes a deliberate turn-off, even if unsubscribe fails midway
    writePromptPrefs({ optedOut: true });
    try {
      await unsubscribeFromPush();
      setPushSubscribed(false);
    } catch (e) {
      setPushError(e.message);
    } finally {
      setPushBusy(false);
    }
  }

  // ---------------- usia kehamilan ----------------
  const gestationalAge = useMemo(() => computeGestationalAge(hpht, todayISO()), [hpht]);
  const hpl = useMemo(() => computeHPL(hpht), [hpht]);
  const gaProgressPct = gestationalProgressPct(gestationalAge);
  const trimester = trimesterForDate(hpht, todayISO());

  // PRE-pregnancy BMI only, never from a logged weight (see bmiCategory caveat)
  const bmi = useMemo(() => computeBMI(prePregWeightKg, heightCm), [prePregWeightKg, heightCm]);
  const bmiCat = bmiCategory(bmi);

  // ---------------- konfigurasi nutrisi ----------------
  const mode = effectiveMode(role, profileRow?.nutrition_mode);
  const isPrenatal = mode === "prenatal";
  const goalCtx = useMemo(() => contextFor({ ...(profileRow || {}), hpht }, role), [profileRow, hpht, role]);
  const effectiveGoals = useMemo(() => resolveEffectiveGoals(goalRows, goalCtx), [goalRows, goalCtx]);
  const customGoalRows = useMemo(() => goalRows.filter((g) => !ALL_TRACKED_NUTRIENTS.includes(g.nutrient_key)), [goalRows]);
  const configuredCustomKeys = useMemo(() => new Set(customGoalRows.map((g) => g.nutrient_key)), [customGoalRows]);
  const unconfiguredKnownExtras = knownExtraSlugs.filter((e) => !configuredCustomKeys.has(e.slug));

  function goalDraftFor(key) {
    const current = effectiveGoals[key];
    return goalDrafts[key] || { goalType: current.goalType, targetValue: String(current.targetValue) };
  }
  function setGoalDraftField(key, field, value) {
    setGoalDrafts((prev) => ({ ...prev, [key]: { ...goalDraftFor(key), [field]: value } }));
  }
  function isGoalDirty(key) {
    const draft = goalDraftFor(key);
    const current = effectiveGoals[key];
    return draft.goalType !== current.goalType || draft.targetValue !== String(current.targetValue);
  }

  // Only direction + target are editable; label/unit come from effectiveGoals
  async function saveGoal(key) {
    const draft = goalDraftFor(key);
    const current = effectiveGoals[key];
    setGoalErrors((prev) => ({ ...prev, [key]: "" }));
    const value = parseFloat(draft.targetValue);
    if (!draft.targetValue.trim() || isNaN(value) || value <= 0) {
      setGoalErrors((prev) => ({ ...prev, [key]: "Masukkan angka target yang valid." }));
      return;
    }
    setGoalSaving((prev) => ({ ...prev, [key]: true }));
    const { data, error } = await supabase.from("nutrient_goals").upsert(
      {
        user_id: user.id, nutrient_key: key, label: current.label, unit: current.unit,
        goal_type: draft.goalType, target_value: value, is_custom: current.isCustom,
      },
      { onConflict: "user_id,nutrient_key" }
    ).select().maybeSingle();
    setGoalSaving((prev) => ({ ...prev, [key]: false }));
    if (error) { setGoalErrors((prev) => ({ ...prev, [key]: error.message })); return; }
    setGoalRows((prev) => [...prev.filter((g) => g.nutrient_key !== key), data]);
    setGoalDrafts((prev) => { const next = { ...prev }; delete next[key]; return next; });
  }

  async function handleDeleteCustomGoal(key, id) {
    setGoalRows((prev) => prev.filter((g) => g.id !== id));
    setGoalDrafts((prev) => { const next = { ...prev }; delete next[key]; return next; });
    await supabase.from("nutrient_goals").delete().eq("id", id);
  }

  async function handleAddCustomGoal() {
    setCustomError("");
    const picked = customPickSlug !== CUSTOM_FREE_TEXT ? knownExtraSlugs.find((e) => e.slug === customPickSlug) : null;
    const label = (picked ? picked.label : customLabel).trim();
    const unit = (picked ? picked.unit : customUnit).trim();
    const nutrientKey = picked ? picked.slug : slugifyNutrientLabel(label);
    if (!label) { setCustomError("Isi dulu nama nutrisinya, atau pilih dari daftar."); return; }
    if (!nutrientKey) { setCustomError("Nama nutrisi tidak valid — coba nama lain."); return; }
    const value = parseFloat(customTargetValue);
    if (!customTargetValue.trim() || isNaN(value) || value <= 0) { setCustomError("Masukkan angka target/batas yang valid."); return; }
    setCustomSaving(true);
    const { data, error } = await supabase.from("nutrient_goals").insert({
      user_id: user.id, nutrient_key: nutrientKey, label, unit, goal_type: customGoalType, target_value: value, is_custom: true,
    }).select().maybeSingle();
    setCustomSaving(false);
    if (error) {
      setCustomError(error.code === "23505" ? "Nutrisi ini sudah dikonfigurasi — edit langsung di daftar di atas." : error.message);
      return;
    }
    setGoalRows((prev) => [...prev, data]);
    setCustomPickSlug(CUSTOM_FREE_TEXT);
    setCustomLabel(""); setCustomUnit(""); setCustomTargetValue(""); setCustomGoalType("max");
  }

  // ---------------- berat badan (weight_logs) ----------------
  const latestWeightRow = weightLogs.length > 0 ? weightLogs[weightLogs.length - 1] : null;
  const firstWeightRow = weightLogs.length > 0 ? weightLogs[0] : null;
  const totalGainRange = bmiCat ? TOTAL_GAIN_RANGE_KG[bmiCat] : null;
  const gaForLatest = latestWeightRow ? computeGestationalAge(hpht, latestWeightRow.date) : null;
  const expectedRangeLatest = gaForLatest ? expectedGainRangeAtWeek(bmiCat, gaForLatest.weeks) : null;
  const actualGainLatest = (latestWeightRow && prePregWeightKg != null) ? latestWeightRow.weight_kg - prePregWeightKg : null;
  const gainStatusLatest = actualGainLatest != null ? gainStatusForWeek(actualGainLatest, expectedRangeLatest) : null;
  const monthlyGain = useMemo(() => computeMonthlyGain(weightLogs, prePregWeightKg), [weightLogs, prePregWeightKg]);

  function openHphtForm() {
    setHphtInputMode("hpht");
    setHphtDraft(hpht || "");
    setHphtError("");
    setHphtEditing(true);
  }

  // Switching mode converts the typed value instead of clearing it
  function switchHphtMode(mode) {
    if (mode === hphtInputMode) return;
    if (hphtDraft) {
      setHphtDraft((mode === "hpl" ? computeHPL(hphtDraft) : computeHPHTFromHPL(hphtDraft)) || "");
    }
    setHphtInputMode(mode);
  }

  async function saveHpht() {
    setHphtError("");
    if (!hphtDraft) {
      setHphtError(hphtInputMode === "hpl" ? "Pilih tanggal HPL dulu." : "Pilih tanggal HPHT dulu.");
      return;
    }
    const hphtToSave = hphtInputMode === "hpl" ? computeHPHTFromHPL(hphtDraft) : hphtDraft;
    if (!computeGestationalAge(hphtToSave, todayISO())) {
      setHphtError("Tanggal ini menghasilkan usia kehamilan yang tidak valid (di masa depan). Cek lagi tanggalnya.");
      return;
    }
    setHphtSaving(true);
    const { error } = await supabase.from("profiles").upsert({ user_id: user.id, hpht: hphtToSave }, { onConflict: "user_id" });
    setHphtSaving(false);
    if (error) { setHphtError(error.message); return; }
    setHpht(hphtToSave);
    setHphtEditing(false);
  }

  // ---------------- calon nama bayi ----------------
  async function handleAdd() {
    setFormError("");
    const name = formName.trim();
    if (!name) { setFormError("Isi dulu namanya."); return; }
    setFormSaving(true);
    const row = { user_id: user.id, name, gender: formGender || null, note: formNote.trim() || null };
    const { data, error } = await supabase.from("baby_names").insert(row).select().maybeSingle();
    setFormSaving(false);
    if (error) { setFormError(error.message); return; }
    setNames((prev) => [...prev, data].sort((a, b) => (b.is_favorite - a.is_favorite) || a.name.localeCompare(b.name)));
    setFormName("");
    setFormGender("");
    setFormNote("");
  }

  async function toggleFavorite(id, current) {
    setNames((prev) => [...prev].map((n) => (n.id === id ? { ...n, is_favorite: !current } : n))
      .sort((a, b) => (b.is_favorite - a.is_favorite) || a.name.localeCompare(b.name)));
    await supabase.from("baby_names").update({ is_favorite: !current }).eq("id", id);
  }

  async function handleDelete(id) {
    setNames((prev) => prev.filter((n) => n.id !== id));
    await supabase.from("baby_names").delete().eq("id", id);
  }

  // ---------------- tabs ----------------
  const tabs = profileTabsFor({ mode, menuKeys: member.menu?.map((m) => m.key) });
  const tabsSig = tabs.map((t) => `${t.key}${t.locked ? "!" : ""}`).join(",");

  // Hash drives the tab on load/back-forward; re-resolved when mode or saved menu changes
  useEffect(() => {
    const sync = () => {
      const key = window.location.hash.replace(/^#/, "").toLowerCase();
      const locked = tabs.find((t) => t.key === key && t.locked);
      setLockedNotice(locked || null);
      setActiveTab(resolveProfileTab(key, tabs));
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabsSig]);

  function selectTab(tab) {
    if (tab.locked) { setLockedNotice(tab); return; }
    setLockedNotice(null);
    setActiveTab(tab.key);
    window.history.replaceState(null, "", `#${tab.key}`);
    // Keep the new tab's top in view when switching from deep in a long tab
    const anchor = tabsAnchorRef.current;
    if (anchor && window.scrollY > anchor.offsetTop) window.scrollTo({ top: anchor.offsetTop });
  }
  const kehamilanTab = tabs.find((t) => t.key === "kehamilan");

  if (loading) return <div className="center-loading">Memuat data…</div>;

  const filtered = names.filter((n) => {
    if (filter === "all") return true;
    if (filter === "favorite") return n.is_favorite;
    return n.gender === filter;
  });

  // ---------------- weight trend geometry ----------------
  const canShowGainBand = !!(isPrenatal && bmiCat && hpht && prePregWeightKg != null);
  const weightTrendData = weightLogs.map((row) => {
    let expectedMinKg = null, expectedMaxKg = null;
    if (canShowGainBand) {
      const ga = computeGestationalAge(hpht, row.date);
      const expected = ga ? expectedGainRangeAtWeek(bmiCat, ga.weeks) : null;
      if (expected) {
        expectedMinKg = prePregWeightKg + expected.minKg;
        expectedMaxKg = prePregWeightKg + expected.maxKg;
      }
    }
    return { date: row.date, weight: Number(row.weight_kg), expectedMinKg, expectedMaxKg };
  });
  const wtw = Math.max(560, weightTrendData.length * 90), wth = 300;
  const wpadL = 44, wpadR = 16, wpadT = 16, wpadB = 34;
  const wplotW = wtw - wpadL - wpadR, wplotH = wth - wpadT - wpadB;
  let wMinVal = Infinity, wMaxVal = -Infinity;
  weightTrendData.forEach((d) => {
    [d.weight, d.expectedMinKg, d.expectedMaxKg].forEach((v) => {
      if (v != null) { if (v < wMinVal) wMinVal = v; if (v > wMaxVal) wMaxVal = v; }
    });
  });
  if (!Number.isFinite(wMinVal)) { wMinVal = 0; wMaxVal = 1; } // defensive — panel gated on length > 0
  const wSpan = Math.max(wMaxVal - wMinVal, 1);
  const wValPad = wSpan * 0.15;
  wMinVal -= wValPad; wMaxVal += wValPad;
  const wxPos = (i) => wpadL + (weightTrendData.length === 1 ? wplotW / 2 : (i / (weightTrendData.length - 1)) * wplotW);
  const wyPos = (v) => wpadT + wplotH - ((v - wMinVal) / (wMaxVal - wMinVal)) * wplotH;
  const wGridTicks = Array.from({ length: 5 }, (_, i) => wMinVal + (i * (wMaxVal - wMinVal)) / 4);
  const weightPoints = weightTrendData.map((d, i) => `${wxPos(i)},${wyPos(d.weight)}`).join(" ");
  const expectedMinPoints = weightTrendData.map((d, i) => (d.expectedMinKg != null ? `${wxPos(i)},${wyPos(d.expectedMinKg)}` : null)).filter(Boolean).join(" ");
  const expectedMaxPoints = weightTrendData.map((d, i) => (d.expectedMaxKg != null ? `${wxPos(i)},${wyPos(d.expectedMaxKg)}` : null)).filter(Boolean).join(" ");

  // ---------------- monthly gain bar chart geometry ----------------
  const mtw = Math.max(420, monthlyGain.length * 80), mth = 220;
  const mpadL = 44, mpadR = 16, mpadT = 16, mpadB = 28;
  const mplotW = mtw - mpadL - mpadR, mplotH = mth - mpadT - mpadB;
  let mMinVal = 0, mMaxVal = 0;
  monthlyGain.forEach((d) => { if (d.gainKg < mMinVal) mMinVal = d.gainKg; if (d.gainKg > mMaxVal) mMaxVal = d.gainKg; });
  if (mMinVal === 0 && mMaxVal === 0) mMaxVal = 1; // defensive — panel gated on length > 0
  mMaxVal *= 1.15;
  if (mMinVal < 0) mMinVal *= 1.15;
  const myPos = (v) => mpadT + mplotH - ((v - mMinVal) / (mMaxVal - mMinVal)) * mplotH;
  const mZeroY = myPos(0);
  const mBarSlot = monthlyGain.length > 0 ? mplotW / monthlyGain.length : mplotW;
  const mBarWidth = Math.min(36, mBarSlot * 0.5);
  const mxCenter = (i) => mpadL + (i + 0.5) * mBarSlot;
  const mGridTicks = Array.from({ length: 5 }, (_, i) => mMinVal + (i * (mMaxVal - mMinVal)) / 4);

  return (
    <div className="wrap">
      <AppNav member={member} onLogout={handleLogout} />

      <div className="bloom-header">
        <p className="bloom-eyebrow">Profil · {role ? ROLE_LABEL[role] : "keluarga"} · {MODE_LABEL[mode].toLowerCase()}</p>
        <h1 className="bloom-title">Profil</h1>
        <p className="bloom-sub">
          {isPrenatal
            ? "Keluargamu, usia kehamilan, dan daftar calon nama bayi — data pribadi yang jarang berubah, terpisah dari pencatatan harian di Dashboard."
            : "Keluargamu, data diri untuk target gizi, menu, dan preferensi Career radar — terpisah dari pencatatan harian di Dashboard."}
        </p>
      </div>

      <div ref={tabsAnchorRef} />
      <div className="profile-tabs" role="tablist" aria-label="Bagian profil">
        {tabs.map((t) => {
          const Icon = TAB_ICONS[t.key];
          const active = t.key === activeTab;
          return (
            <button
              key={t.key} type="button" role="tab" id={`profile-tab-${t.key}`}
              aria-selected={active} aria-controls={`profile-panel-${t.key}`} aria-disabled={t.locked || undefined}
              className={`profile-tab${active ? " active" : ""}${t.locked ? " locked" : ""}`}
              onClick={() => selectTab(t)}
            >
              <span className="profile-tab-icon">
                <Icon size={19} />
                {t.locked && <Lock size={10} className="profile-tab-lock" />}
              </span>
              <span className="profile-tab-label">{t.label}</span>
            </button>
          );
        })}
      </div>
      {lockedNotice && (
        <div className="profile-tab-hint" role="status">
          <Lock size={13} />
          <span>{lockedTabHint(lockedNotice)}</span>
          <button type="button" className="btn-ghost" onClick={() => selectTab(tabs[0])}>Buka Akun</button>
        </div>
      )}

      {activeTab === "akun" && (
      <div className="bloom-grid" role="tabpanel" id="profile-panel-akun" aria-labelledby="profile-tab-akun">
        {/* Nama — dipakai untuk sapaan personal di notifikasi Web Push */}
        <div className="panel full">
          <h2>
            Nama
            <HelpTip>
              Dipakai buat menyapa kamu secara personal di notifikasi pengingat Bloom (mis. "Pagi,
              Sarah!"). Boleh dikosongkan — notifikasinya tetap jalan pakai sapaan umum.
            </HelpTip>
          </h2>
          <div className="manual-form-row">
            <input
              type="text" placeholder="Nama kamu (mis. Sarah)"
              value={nameDraft} onChange={(e) => setNameDraft(e.target.value)}
            />
            <button className="manual-form-save" onClick={saveName} disabled={nameSaving || nameDraft.trim() === name}>
              {nameSaving ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
          {nameError && <div className="error-box"><AlertTriangle size={13} /> {nameError}</div>}
        </div>

        {/* Keluarga — anggota, kode undangan, keluar/hapus anggota */}
        <div className="panel full">
          <h2>
            <Users size={18} /> Keluarga{member.family ? ` · ${member.family.name}` : ""}
            <HelpTip label="Soal keluarga">
              Setiap anggota punya akun dan data sendiri — menu makan, jurnal, dan Career radar
              tidak bisa dilihat anggota lain. Yang dibagi cuma daftar anggota keluarga ini.
              Bagikan kode undangan supaya anggota lain bisa bergabung.
            </HelpTip>
          </h2>
          {member.family && (
            <div className="invite-row">
              <span className="invite-label">Kode undangan</span>
              <code className="invite-code">{member.family.invite_code}</code>
              <button className="btn-ghost" onClick={copyInviteCode}><Copy size={13} /> {codeCopied ? "Tersalin" : "Salin"}</button>
              {member.isOwner && (
                <ConfirmButton className="btn-ghost" onConfirm={regenerateCode} confirmLabel="Ya, buat baru"
                  confirmTitle="Buat kode undangan baru?" note="Kode lama tidak bisa dipakai lagi.">
                  <RefreshCw size={13} /> Kode baru
                </ConfirmButton>
              )}
            </div>
          )}
          <div className="family-roster">
            {roster.map((m) => (
              <div className="family-member" key={m.user_id}>
                <div className="avatar small">{(m.name || m.email || "?").charAt(0).toUpperCase()}</div>
                <div className="family-member-info">
                  <div className="family-member-name">
                    {m.name || m.email}{m.is_me ? " (kamu)" : ""}
                  </div>
                  <div className="family-member-meta">
                    {ROLE_LABEL[m.role]}{m.is_owner ? " · pembuat keluarga" : ""}
                  </div>
                </div>
                {member.isOwner && !m.is_me && (
                  <ConfirmButton className="action-btn danger" title="Keluarkan dari keluarga"
                    confirmTitle={`Keluarkan ${m.name || m.email} dari keluarga?`}
                    confirmLabel="Ya, keluarkan" onConfirm={() => removeMember(m.user_id)}>
                    <UserMinus size={13} /> Keluarkan
                  </ConfirmButton>
                )}
              </div>
            ))}
          </div>
          {familyError && <div className="error-box"><AlertTriangle size={13} /> {familyError}</div>}
          <div className="manual-form-actions" style={{ marginTop: 12 }}>
            <ConfirmButton className="manual-form-cancel" onConfirm={leaveFamily} confirmLabel="Ya, keluar"
              confirmTitle="Keluar dari keluarga ini?"
              note={member.isOwner && roster.length > 1 ? "Kepemilikan pindah ke anggota terlama." : "Datamu tetap tersimpan."}>
              Keluar dari keluarga
            </ConfirmButton>
          </div>
        </div>

        {/* Notifikasi — Web Push (lihat lib/push.js + app/api/cron/reminders) */}
        <div className="panel full">
          <h2>
            Notifikasi
            <HelpTip label="Soal notifikasi push">
              Kalau diaktifkan, Bloom mengirim 4 pengingat tiap hari: pagi (sapaan + semangat/fakta
              kehamilan), siang (ajakan makan siang + fakta gizi), malam pukul 19:00 (kalau menu
              atau vitamin hari ini belum dicatat), dan menjelang tidur (pengingat istirahat +
              afirmasi). Di iPhone, tambahkan Bloom ke Layar Utama dulu (Safari → Share → Add to
              Home Screen) — notifikasi cuma bisa muncul lewat itu di iOS 16.4 ke atas.
            </HelpTip>
          </h2>
          {!pushSupported ? (
            <p className="format-hint" style={{ marginTop: 0 }}>
              <AlertTriangle size={13} /> Push notification belum didukung di browser ini.
            </p>
          ) : (
            <>
              {pushPermission === "denied" && (
                <div className="error-box">
                  <AlertTriangle size={13} /> Izin notifikasi ditolak di browser ini. Aktifkan lagi lewat pengaturan situs
                  (biasanya ikon gembok di address bar), lalu muat ulang halaman ini.
                </div>
              )}
              {pushSubscribed ? (
                <button className="manual-form-cancel" onClick={handleDisablePush} disabled={pushBusy}>
                  {pushBusy ? "Memproses…" : "Matikan pengingat"}
                </button>
              ) : (
                <button
                  className="manual-form-save" onClick={handleEnablePush}
                  disabled={pushBusy || pushPermission === "denied"}
                >
                  {pushBusy ? "Memproses…" : "Aktifkan pengingat"}
                </button>
              )}
              {pushError && <div className="error-box"><AlertTriangle size={13} /> {pushError}</div>}
            </>
          )}
        </div>

        {/* Menu — item navigasi yang tampil untuk anggota ini */}
        <div className="panel full">
          <h2>
            <LayoutGrid size={18} /> Menu
            <HelpTip>Pilih fitur yang mau kamu pakai. Profil selalu tampil karena pengaturan ada di sini.</HelpTip>
          </h2>
          <div className="menu-toggle-list">
            {MENU_ITEMS.map((m) => (
              <label key={m.key} className={`menu-toggle ${ALWAYS_ON.has(m.key) ? "locked" : ""}`}>
                <input type="checkbox" checked={ALWAYS_ON.has(m.key) || !!menuDraft[m.key]} disabled={ALWAYS_ON.has(m.key)}
                  onChange={(e) => setMenuDraft((d) => ({ ...d, [m.key]: e.target.checked }))} />
                <span>{m.key === "career" ? "Career radar" : m.label}</span>
              </label>
            ))}
          </div>
          <div className="manual-form-actions">
            <button className="manual-form-save" onClick={saveMenu} disabled={menuSaving}>{menuSaving ? "Menyimpan…" : "Simpan menu"}</button>
          </div>
          {menuMsg && <p className="format-hint">{menuMsg}</p>}
        </div>
      </div>
      )}

      {activeTab === "dashboard" && (
      <div className="bloom-grid" role="tabpanel" id="profile-panel-dashboard" aria-labelledby="profile-tab-dashboard">
        {/* Tentang aku — tanggal lahir & jenis kelamin untuk target AKG 2019 */}
        <div className="panel full">
          <h2>
            <UserRound size={18} /> Tentang aku
            <HelpTip label="Kenapa ini dibutuhkan">
              Dipakai untuk memilih target gizi harian dari AKG 2019 (Permenkes 28/2019) sesuai
              kelompok usia dan jenis kelaminmu — kebutuhan anak 8 tahun jauh berbeda dengan orang
              dewasa. Target yang sudah kamu ubah sendiri tidak ikut berubah.
            </HelpTip>
          </h2>
          <div className="manual-form-row">
            <label className="extra-nutrient-label" style={{ flexBasis: "100%" }}>Tanggal lahir</label>
            <input type="date" value={aboutDraft.birth_date} max={todayISO()}
              onChange={(e) => setAboutDraft((d) => ({ ...d, birth_date: e.target.value }))} />
          </div>
          {role !== "mom" && (
            <div className="choice-row" style={{ marginTop: 10 }}>
              {[["male", "Laki-laki"], ["female", "Perempuan"]].map(([key, label]) => (
                <button key={key} type="button" className={`choice-btn ${aboutDraft.sex === key ? "active" : ""}`}
                  onClick={() => setAboutDraft((d) => ({ ...d, sex: key }))}>{label}</button>
              ))}
            </div>
          )}
          <div className="manual-form-actions">
            <button className="manual-form-save" onClick={saveAbout} disabled={aboutSaving}>
              {aboutSaving ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
          {aboutMsg && <p className="format-hint">{aboutMsg}</p>}
        </div>

        {/* Mode pelacak gizi — khusus Ibu: kehamilan → menyusui → reguler */}
        {role === "mom" && (
          <div className="panel full">
            <h2>
              <HeartPulse size={18} /> Mode pelacak gizi
              <HelpTip label="Soal mode">
                Kehamilan memakai target per trimester (seperti sebelumnya). Menyusui dan Reguler
                memakai AKG 2019 sesuai usiamu — Menyusui ditambah kebutuhan ibu menyusui (6 bulan
                pertama / kedua, dari tanggal lahir bayi). Saat ganti mode, target nutrisi tetap
                disetel ulang ke angka bawaan mode baru; nutrisi kustom dan semua catatan lama tetap ada.
              </HelpTip>
            </h2>
            <div className="choice-row">
              {NUTRITION_MODES.map((m) => (
                <button key={m} type="button" className={`choice-btn ${modeDraft === m ? "active" : ""}`}
                  onClick={() => setModeDraft(m)}>{MODE_LABEL[m]}</button>
              ))}
            </div>
            {modeDraft === "lactation" && (
              <div className="manual-form-row">
                <label className="extra-nutrient-label" style={{ flexBasis: "100%" }}>Tanggal lahir bayi</label>
                <input type="date" value={lactationDraft} max={todayISO()} onChange={(e) => setLactationDraft(e.target.value)} />
              </div>
            )}
            {modeError && <div className="error-box"><AlertTriangle size={13} /> {modeError}</div>}
            <div className="manual-form-actions">
              {modeDraft !== mode ? (
                <ConfirmButton className="manual-form-save" onConfirm={saveMode} confirmLabel={`Ya, ganti ke ${MODE_LABEL[modeDraft]}`}
                  confirmTitle={`Ganti ke mode ${MODE_LABEL[modeDraft]}?`}
                  note="Target nutrisi tetap akan disetel ulang.">
                  {modeSaving ? "Menyimpan…" : `Ganti ke mode ${MODE_LABEL[modeDraft]}`}
                </ConfirmButton>
              ) : modeDraft === "lactation" && lactationDraft !== (profileRow?.lactation_start || "") ? (
                <button className="manual-form-save" onClick={saveMode} disabled={modeSaving}>
                  {modeSaving ? "Menyimpan…" : "Simpan tanggal lahir bayi"}
                </button>
              ) : (
                <p className="format-hint" style={{ margin: 0 }}>Mode sekarang: <strong>{MODE_LABEL[mode]}</strong></p>
              )}
            </div>
          </div>
        )}

        {/* Konfigurasi nutrisi — per-nutrient targets/limits, incl. custom ones */}
        <div className="panel full">
          <h2>
            <Target size={18} /> Konfigurasi nutrisi
            <HelpTip label="Soal target & batas nutrisi">
              Tiap nutrisi bisa kamu atur sendiri arahnya: &quot;capai minimal&quot; (mis. protein)
              atau &quot;jangan sampai lewat batas&quot; (mis. gula) — termasuk nutrisi kustom yang
              pernah tercatat dari foto label makanan/vitamin. Perubahan di sini langsung dipakai di
              Dashboard, peringatan batas harian, dan analisis chat gizi Bloom.
            </HelpTip>
          </h2>

          <h3 style={{ marginTop: 0 }}>Nutrisi tetap</h3>
          <div className="goal-list">
            {ALL_TRACKED_NUTRIENTS.map((key) => {
              const draft = goalDraftFor(key);
              const current = effectiveGoals[key];
              const dirty = isGoalDirty(key);
              return (
                <div className="goal-row" key={key}>
                  <span className="goal-row-name">{current.label}</span>
                  <div className="goal-row-controls">
                    <div className="goal-direction-toggle">
                      <button
                        type="button" className={`goal-direction-btn ${draft.goalType === "min" ? "active" : ""}`}
                        onClick={() => setGoalDraftField(key, "goalType", "min")}
                      >
                        Capai minimal
                      </button>
                      <button
                        type="button" className={`goal-direction-btn ${draft.goalType === "max" ? "active" : ""}`}
                        onClick={() => setGoalDraftField(key, "goalType", "max")}
                      >
                        Jangan lewat batas
                      </button>
                    </div>
                    <input
                      type="number" inputMode="decimal" min="0" step="any" className="goal-value-input"
                      value={draft.targetValue} onChange={(e) => setGoalDraftField(key, "targetValue", e.target.value)}
                    />
                    <span className="goal-unit">{current.unit}</span>
                    {dirty && (
                      <button className="manual-form-save goal-save-btn" onClick={() => saveGoal(key)} disabled={goalSaving[key]}>
                        {goalSaving[key] ? "…" : "Simpan"}
                      </button>
                    )}
                  </div>
                  {goalErrors[key] && <div className="error-box"><AlertTriangle size={13} /> {goalErrors[key]}</div>}
                </div>
              );
            })}
          </div>

          <div className="divider" />

          <h3>Nutrisi kustom</h3>
          {customGoalRows.length === 0 ? (
            <p className="format-hint" style={{ marginTop: 0 }}>
              Belum ada nutrisi kustom yang diatur. Tambahkan dari nutrisi yang pernah kamu catat,
              atau isi manual di bawah.
            </p>
          ) : (
            <div className="goal-list scroll-box">
              {customGoalRows.map((row) => {
                const key = row.nutrient_key;
                const draft = goalDraftFor(key);
                const current = effectiveGoals[key];
                const dirty = isGoalDirty(key);
                return (
                  <div className="goal-row" key={key}>
                    <span className="goal-row-name">{current.label}</span>
                    <div className="goal-row-controls">
                      <div className="goal-direction-toggle">
                        <button
                          type="button" className={`goal-direction-btn ${draft.goalType === "min" ? "active" : ""}`}
                          onClick={() => setGoalDraftField(key, "goalType", "min")}
                        >
                          Capai minimal
                        </button>
                        <button
                          type="button" className={`goal-direction-btn ${draft.goalType === "max" ? "active" : ""}`}
                          onClick={() => setGoalDraftField(key, "goalType", "max")}
                        >
                          Jangan lewat batas
                        </button>
                      </div>
                      <input
                        type="number" inputMode="decimal" min="0" step="any" className="goal-value-input"
                        value={draft.targetValue} onChange={(e) => setGoalDraftField(key, "targetValue", e.target.value)}
                      />
                      <span className="goal-unit">{current.unit}</span>
                      {dirty && (
                        <button className="manual-form-save goal-save-btn" onClick={() => saveGoal(key)} disabled={goalSaving[key]}>
                          {goalSaving[key] ? "…" : "Simpan"}
                        </button>
                      )}
                      <ConfirmButton className="action-btn danger" title="Hapus nutrisi kustom ini" note={`Target "${current.label}" dihapus.`} onConfirm={() => handleDeleteCustomGoal(key, row.id)}>
                        <Trash2 size={13} /> Hapus
                      </ConfirmButton>
                    </div>
                    {goalErrors[key] && <div className="error-box"><AlertTriangle size={13} /> {goalErrors[key]}</div>}
                  </div>
                );
              })}
            </div>
          )}

          <h3>Tambah nutrisi kustom</h3>
          <div className="manual-form">
            <div className="manual-form-row">
              <select
                className="babyname-gender-select" value={customPickSlug}
                onChange={(e) => setCustomPickSlug(e.target.value)}
              >
                <option value={CUSTOM_FREE_TEXT}>Nama manual…</option>
                {unconfiguredKnownExtras.map((e) => (
                  <option key={e.slug} value={e.slug}>{e.label} ({e.unit || "tanpa satuan"})</option>
                ))}
              </select>
            </div>
            {customPickSlug === CUSTOM_FREE_TEXT && (
              <div className="manual-form-row">
                <input
                  type="text" placeholder="Nama nutrisi (mis. Laktosa)"
                  value={customLabel} onChange={(e) => setCustomLabel(e.target.value)}
                />
                <input
                  type="text" placeholder="Satuan (mis. g)"
                  value={customUnit} onChange={(e) => setCustomUnit(e.target.value)}
                />
              </div>
            )}
            <div className="manual-form-row">
              <div className="goal-direction-toggle">
                <button type="button" className={`goal-direction-btn ${customGoalType === "min" ? "active" : ""}`} onClick={() => setCustomGoalType("min")}>
                  Capai minimal
                </button>
                <button type="button" className={`goal-direction-btn ${customGoalType === "max" ? "active" : ""}`} onClick={() => setCustomGoalType("max")}>
                  Jangan lewat batas
                </button>
              </div>
              <input
                type="number" inputMode="decimal" min="0" step="any" placeholder="Target/batas"
                value={customTargetValue} onChange={(e) => setCustomTargetValue(e.target.value)}
              />
            </div>
            {customError && <div className="error-box"><AlertTriangle size={13} /> {customError}</div>}
            <div className="manual-form-actions">
              <button className="manual-form-save" onClick={handleAddCustomGoal} disabled={customSaving}>
                {customSaving ? "Menyimpan…" : "Tambah nutrisi kustom"}
              </button>
            </div>
          </div>
        </div>

        {/* Berat badan — stat card, range bar, daily trend, monthly gain chart */}
        <div className="panel full">
          <h2>
            <Scale size={18} /> Berat badan
            <HelpTip label="Soal target kenaikan berat badan">
              Target kenaikan (panduan IOM 2009) dihitung dari BMI sebelum hamil — isi di tab
              Kehamilan untuk melihatnya di sini. Panduan umum, bukan pengganti anjuran dokter/bidan,
              dan cuma berlaku untuk kehamilan satu janin (bukan kembar).
            </HelpTip>
          </h2>

          <div className="weight-feature-card">
            <div className="weight-feature-value">{latestWeightRow ? `${latestWeightRow.weight_kg}kg` : "—"}</div>
            <div className="weight-feature-label">
              Berat badan terakhir{latestWeightRow ? ` · ${latestWeightRow.date}` : ""}
            </div>
            {!weightFormOpen && (
              <button type="button" className="weight-add-btn" onClick={openWeightForm}>+ Tambahkan berat</button>
            )}
          </div>

          {weightFormOpen && (
            <div className="manual-form">
              <div className="manual-form-row">
                <input
                  type="number" inputMode="decimal" min="0" step="any" placeholder="Berat badan (kg)"
                  value={weightDraft} onChange={(e) => setWeightDraft(e.target.value)}
                />
              </div>
              {!weightDateOpen ? (
                <button type="button" className="weight-date-toggle" onClick={() => setWeightDateOpen(true)}>
                  Catat untuk tanggal lain (bukan hari ini)
                </button>
              ) : (
                <div className="manual-form-row">
                  <input type="date" value={weightFormDate} onChange={(e) => setWeightFormDate(e.target.value)} />
                </div>
              )}
              {weightError && <div className="error-box"><AlertTriangle size={13} /> {weightError}</div>}
              <div className="manual-form-actions">
                <button className="manual-form-save" onClick={handleSaveWeight} disabled={weightSaving}>
                  {weightSaving ? "Menyimpan…" : "Simpan"}
                </button>
                <button className="manual-form-cancel" onClick={closeWeightForm}>Batal</button>
              </div>
            </div>
          )}

          {latestWeightRow && !weightFormOpen && (
            <div className="manual-form-actions" style={{ marginTop: 10 }}>
              <ConfirmButton className="action-btn danger" title="Hapus catatan berat terakhir"
                note={`${latestWeightRow.weight_kg} kg (${latestWeightRow.date}) dihapus.`}
                onConfirm={() => handleDeleteWeight(latestWeightRow.id)}><Trash2 size={13} /> Hapus catatan terakhir</ConfirmButton>
            </div>
          )}

          {isPrenatal && (!(prePregWeightKg && heightCm) ? (
            <p className="format-hint">
              <AlertTriangle size={14} />
              <span>
                Isi berat badan sebelum hamil & tinggi badan di{" "}
                {kehamilanTab ? (
                  <button type="button" className="profile-tab-link" onClick={() => selectTab(kehamilanTab)}>tab Kehamilan</button>
                ) : "tab Kehamilan"}{" "}
                untuk melihat BMI dan target kenaikan berat badan di sini.
              </span>
            </p>
          ) : (
            <div style={{ marginTop: 14 }}>
              <p className="format-hint" style={{ marginTop: 0 }}>
                BMI sebelum hamil: <strong>{bmi.toFixed(1)}</strong> ·{" "}
                <span style={{ color: BMI_CATEGORY_META[bmiCat]?.color, fontWeight: 600 }}>
                  {BMI_CATEGORY_META[bmiCat]?.label}
                </span>{" "}
                · Target kenaikan total: <strong>{totalGainRange[0]}–{totalGainRange[1]}kg</strong>
              </p>
              {actualGainLatest != null && expectedRangeLatest && gainStatusLatest && (
                <p className="format-hint" style={{ marginTop: 6 }}>
                  Kenaikan sejauh ini: <strong>{actualGainLatest >= 0 ? "+" : ""}{actualGainLatest.toFixed(1)}kg</strong>{" "}
                  (target minggu ke-{gaForLatest.weeks}:{" "}
                  {expectedRangeLatest.minKg.toFixed(1)}–{expectedRangeLatest.maxKg.toFixed(1)}kg) ·{" "}
                  <span style={{ color: GAIN_STATUS_META[gainStatusLatest]?.color, fontWeight: 600 }}>
                    {GAIN_STATUS_META[gainStatusLatest]?.label}
                  </span>
                </p>
              )}
            </div>
          ))}

          {weightLogs.length >= 2 && firstWeightRow && latestWeightRow && (
            <div className="weight-range-bar">
              <div className="weight-range-end">
                <strong>{firstWeightRow.weight_kg}kg</strong>
                <span>Mulai</span>
              </div>
              <div className="weight-range-line" />
              <div className="weight-range-mid">
                <strong>
                  {latestWeightRow.weight_kg - firstWeightRow.weight_kg >= 0 ? "+" : ""}
                  {(latestWeightRow.weight_kg - firstWeightRow.weight_kg).toFixed(1)}kg
                </strong>
                <span>Ubah</span>
              </div>
              <div className="weight-range-line" />
              <div className="weight-range-end">
                <strong>{latestWeightRow.weight_kg}kg</strong>
                <span>Sekarang</span>
              </div>
            </div>
          )}

          <div className="divider" />

          <h3>
            Tren berat badan
            <HelpTip>
              Garis penuh = berat badanmu. Kalau BMI sebelum hamil & HPHT sudah diisi, dua garis
              putus-putus menunjukkan rentang kenaikan berat badan yang diharapkan (panduan IOM) di
              setiap tanggal — idealnya garis beratmu ada DI ANTARA keduanya.
            </HelpTip>
          </h3>
          {weightLogs.length === 0 ? (
            <div className="rings-empty">
              <div style={{ color: "var(--lilac)" }}><Scale size={26} /></div>
              <p>Belum ada catatan berat badan. Klik &quot;Tambahkan berat&quot; di atas untuk mulai.</p>
            </div>
          ) : (
            <>
              <ChartFrame width={wtw} height={wth} padL={wpadL} ticks={wGridTicks.map((v) => ({ y: wyPos(v), label: `${v.toFixed(1)}kg` }))}>
                {wGridTicks.map((v, i) => (
                  <line key={i} x1={wpadL} x2={wtw - wpadR} y1={wyPos(v)} y2={wyPos(v)} stroke="rgba(243,237,233,0.08)" strokeWidth="1" />
                ))}
                {weightTrendData.map((d, i) => (
                  <text key={d.date} x={wxPos(i)} y={wth - wpadB + 18} textAnchor="middle" fill="#a591a3" fontSize="10">{d.date}</text>
                ))}
                {expectedMinPoints && <polyline points={expectedMinPoints} fill="none" stroke="#a591a3" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.6" />}
                {expectedMaxPoints && <polyline points={expectedMaxPoints} fill="none" stroke="#a591a3" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.6" />}
                <polyline points={weightPoints} fill="none" stroke="#C9A6D0" strokeWidth="2.5" />
                {weightTrendData.map((d, i) => <circle key={i} cx={wxPos(i)} cy={wyPos(d.weight)} r="3.5" fill="#C9A6D0" />)}
                {weightTrendData.map((d, i) => (
                  <text key={`v${i}`} x={wxPos(i)} y={wyPos(d.weight) - 9} textAnchor="middle" className="chart-point-label">{d.weight.toFixed(1)}</text>
                ))}
              </ChartFrame>
              <div className="legend">
                <div className="legend-item"><span className="legend-dot" style={{ background: "#C9A6D0" }} />Berat badan</div>
                {canShowGainBand && (
                  <div className="legend-item"><span className="legend-dot" style={{ background: "#a591a3" }} />Rentang target (IOM)</div>
                )}
              </div>
            </>
          )}

          <div className="divider" />

          <h3>
            Riwayat — peningkatan berat bulanan
            <HelpTip>
              Kenaikan berat badan per bulan, dibandingkan dengan bulan sebelumnya (atau berat
              sebelum hamil untuk bulan pertama).
            </HelpTip>
          </h3>
          {monthlyGain.length === 0 ? (
            <div className="rings-empty">
              <p>Belum cukup data untuk melihat peningkatan bulanan.</p>
            </div>
          ) : (
            <ChartFrame width={mtw} height={mth} padL={mpadL} ticks={mGridTicks.map((v) => ({ y: myPos(v), label: `${v.toFixed(1)}kg` }))}>
                {mGridTicks.map((v, i) => (
                  <line key={i} x1={mpadL} x2={mtw - mpadR} y1={myPos(v)} y2={myPos(v)} stroke="rgba(243,237,233,0.08)" strokeWidth="1" />
                ))}
                <line x1={mpadL} x2={mtw - mpadR} y1={mZeroY} y2={mZeroY} stroke="#F3EDE9" strokeWidth="1.2" opacity="0.4" />
                {monthlyGain.map((d, i) => {
                  const top = d.gainKg >= 0 ? myPos(d.gainKg) : mZeroY;
                  const height = Math.abs(myPos(d.gainKg) - mZeroY);
                  return (
                    <rect
                      key={d.month} x={mxCenter(i) - mBarWidth / 2} y={top} width={mBarWidth}
                      height={Math.max(height, 1)} rx="3" fill="#E0A94A"
                    />
                  );
                })}
                {monthlyGain.map((d, i) => (
                  <text key={d.month} x={mxCenter(i)} y={mth - mpadB + 18} textAnchor="middle" fill="#a591a3" fontSize="10">{d.month}</text>
                ))}
                {monthlyGain.map((d, i) => (
                  <text
                    key={`v${d.month}`} x={mxCenter(i)} textAnchor="middle" className="chart-point-label"
                    y={d.gainKg >= 0 ? myPos(d.gainKg) - 6 : myPos(d.gainKg) + 13}
                  >{formatSigned(d.gainKg)} kg</text>
                ))}
            </ChartFrame>
          )}
        </div>
      </div>
      )}

      {activeTab === "kehamilan" && isPrenatal && (<>
      <div className="bloom-grid" role="tabpanel" id="profile-panel-kehamilan" aria-labelledby="profile-tab-kehamilan">
        {/* Usia kehamilan (dari HPHT) + progress tracker */}
        <div className="panel full">
          <h2>
            Usia kehamilan
            <HelpTip label="Apa itu HPHT">
              <strong>HPHT</strong> = Hari Pertama Haid Terakhir, yaitu tanggal mulai menstruasi
              terakhirmu sebelum hamil. Ini patokan standar dokter/bidan untuk menghitung usia
              kehamilan dan HPL (Hari Perkiraan Lahir) — Bloom memakai tanggal yang sama (aturan
              Naegele: HPL = HPHT + 280 hari).
            </HelpTip>
          </h2>
          {!hpht && !hphtEditing && (
            <button className="manual-form-save" onClick={openHphtForm}>+ Isi tanggal</button>
          )}
          {hphtEditing && (
            <div className="hpht-form">
              <div className="name-filter-row">
                <button
                  type="button" className={`name-filter-btn ${hphtInputMode === "hpht" ? "active" : ""}`}
                  onClick={() => switchHphtMode("hpht")}
                >
                  Saya tahu HPHT
                </button>
                <button
                  type="button" className={`name-filter-btn ${hphtInputMode === "hpl" ? "active" : ""}`}
                  onClick={() => switchHphtMode("hpl")}
                >
                  Saya tahu HPL (dari dokter)
                </button>
              </div>
              <label className="extra-nutrient-label">
                {hphtInputMode === "hpl"
                  ? "HPL — tanggal perkiraan lahir yang diberikan dokter/USG"
                  : "HPHT — tanggal hari pertama haid terakhirmu"}
              </label>
              <input type="date" value={hphtDraft} onChange={(e) => setHphtDraft(e.target.value)} />
              {hphtInputMode === "hpl" && hphtDraft && (
                <p className="format-hint">→ HPHT dihitung otomatis: {formatDateID(computeHPHTFromHPL(hphtDraft))}</p>
              )}
              {hphtError && <div className="error-box"><AlertTriangle size={13} /> {hphtError}</div>}
              <div className="manual-form-actions">
                <button className="manual-form-save" onClick={saveHpht} disabled={hphtSaving}>
                  {hphtSaving ? "Menyimpan…" : "Simpan"}
                </button>
                <button className="manual-form-cancel" onClick={() => setHphtEditing(false)}>Batal</button>
              </div>
            </div>
          )}
          {hpht && !hphtEditing && (
            <div className="pregnancy-info">
              <div className="pregnancy-stats">
                <div className="pregnancy-stat">
                  <span className="pregnancy-stat-value">{formatGestationalAge(gestationalAge)}</span>
                  <span className="pregnancy-stat-label">Usia kehamilan</span>
                </div>
                <div className="pregnancy-stat">
                  <span className="pregnancy-stat-value">{formatDateID(hpl)}</span>
                  <span className="pregnancy-stat-label">HPL (perkiraan lahir)</span>
                </div>
                <div className="pregnancy-stat">
                  <span className="pregnancy-stat-value">Trimester {trimester.slice(1)}</span>
                  <span className="pregnancy-stat-label">Dihitung otomatis</span>
                </div>
              </div>
              <div className="water-bar-track">
                <div className="water-bar-fill" style={{ width: `${gaProgressPct}%`, background: "var(--lilac)" }} />
              </div>
              <div className="pregnancy-progress-label">
                <span>Minggu {gestationalAge?.weeks ?? 0} dari {FULL_TERM_WEEKS}</span>
              </div>
              <button className="extra-nutrient-add" style={{ marginTop: 12 }} onClick={openHphtForm}>Ubah HPHT/HPL</button>
            </div>
          )}
        </div>

        {/* Berat & tinggi badan sebelum hamil — optional, used by lib/weight.js */}
        <div className="panel full">
          <h2>
            Berat & tinggi badan sebelum hamil
            <HelpTip label="Kenapa ini dibutuhkan">
              Dipakai untuk menghitung BMI dan target kenaikan berat badan selama kehamilan
              (panduan IOM 2009) — ditampilkan di panel &quot;Berat badan&quot; di tab Dashboard. Boleh
              dikosongkan; panel target kenaikan cuma tidak muncul kalau salah satu belum diisi.
              Panduan umum, bukan pengganti anjuran dokter/bidan (dan cuma berlaku untuk kehamilan
              satu janin, bukan kembar).
            </HelpTip>
          </h2>
          <div className="manual-form-row">
            <input
              type="number" inputMode="decimal" min="0" step="any" placeholder="Berat sebelum hamil (kg)"
              value={bioDraftWeight} onChange={(e) => setBioDraftWeight(e.target.value)}
            />
            <input
              type="number" inputMode="decimal" min="0" step="any" placeholder="Tinggi badan (cm)"
              value={bioDraftHeight} onChange={(e) => setBioDraftHeight(e.target.value)}
            />
          </div>
          {bioError && <div className="error-box"><AlertTriangle size={13} /> {bioError}</div>}
          {bmi != null && (
            <p className="format-hint" style={{ marginTop: 10 }}>
              BMI sebelum hamil: <strong>{bmi.toFixed(1)}</strong> ·{" "}
              <span style={{ color: BMI_CATEGORY_META[bmiCat]?.color, fontWeight: 600 }}>
                {BMI_CATEGORY_META[bmiCat]?.label}
              </span>
            </p>
          )}
          <div className="manual-form-actions">
            <button className="manual-form-save" onClick={saveBio} disabled={bioSaving}>
              {bioSaving ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
        </div>

        {/* Calon nama bayi */}
        <div className="panel full">
          <h2>Tambah calon nama</h2>
          <div className="manual-form">
            <div className="manual-form-row">
              <input
                type="text" placeholder="Nama (mis. Kirana)"
                value={formName} onChange={(e) => setFormName(e.target.value)}
              />
              <select className="babyname-gender-select" value={formGender} onChange={(e) => setFormGender(e.target.value)}>
                <option value="">Tanpa gender</option>
                <option value="boy">Laki-laki</option>
                <option value="girl">Perempuan</option>
                <option value="unisex">Unisex</option>
              </select>
            </div>
            <textarea
              className="journal-textarea" rows={2} placeholder="Arti/catatan (opsional)"
              value={formNote} onChange={(e) => setFormNote(e.target.value)}
            />
            {formError && <div className="error-box"><AlertTriangle size={13} /> {formError}</div>}
            <div className="manual-form-actions">
              <button className="manual-form-save" onClick={handleAdd} disabled={formSaving}>
                {formSaving ? "Menyimpan…" : "Tambah nama"}
              </button>
            </div>
          </div>
        </div>

        <div className="panel full">
          <h3>Daftar calon nama</h3>
          <div className="name-filter-row">
            {FILTERS.map((f) => (
              <button
                key={f.key} className={`name-filter-btn ${filter === f.key ? "active" : ""}`}
                onClick={() => setFilter(f.key)}
              >
                {f.key === "favorite" && <Star size={12} />} {f.label}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="babyname-empty">
              {names.length === 0 ? "Belum ada calon nama. Tambahkan yang pertama di atas 🌱" : "Tidak ada nama di kategori ini."}
            </div>
          ) : (
            <div className="scroll-box">{filtered.map((n) => {
              const g = GENDER_META[n.gender];
              return (
                <div className="babyname-row" key={n.id}>
                  <button
                    className={`babyname-star ${n.is_favorite ? "active" : ""}`}
                    title={n.is_favorite ? "Hapus dari favorit" : "Tandai favorit"}
                    onClick={() => toggleFavorite(n.id, n.is_favorite)}
                  >
                    <Star size={16} fill={n.is_favorite ? "currentColor" : "none"} />
                  </button>
                  <div className="babyname-info">
                    <div className="babyname-name">
                      {n.name}
                      {g && <span className="gender-pill" style={{ color: g.color, borderColor: g.color }}>{g.label}</span>}
                    </div>
                    {n.note && <div className="babyname-note">{n.note}</div>}
                  </div>
                  <ConfirmButton className="action-btn danger" title="Hapus nama ini" confirmTitle={`Hapus "${n.name}" dari daftar?`} onConfirm={() => handleDelete(n.id)}><Trash2 size={13} /> Hapus</ConfirmButton>
                </div>
              );
            })}</div>
          )}
        </div>
      </div>
      <p className="disclaimer">
        Usia kehamilan cuma perkiraan kalender (aturan Naegele: HPHT + 280 hari), bukan pengganti
        perhitungan USG dokter. Daftar calon nama bersifat pribadi dan cuma bisa diakses lewat
        akunmu — cocok buat brainstorming nama bareng pasangan sebelum diputuskan. Target kenaikan
        berat badan mengikuti panduan umum IOM (2009) berdasarkan BMI sebelum hamil, cuma berlaku
        untuk kehamilan satu janin, dan juga bukan anjuran medis personal.
      </p>
      </>)}

      {activeTab === "karier" && (
      <div className="bloom-grid" role="tabpanel" id="profile-panel-karier" aria-labelledby="profile-tab-karier">
        {/* Preferensi Career radar — dipakai pencarian harian + draf surat lamaran */}
        <div className="panel full">
          <h2>
            <Briefcase size={18} /> Preferensi Career radar
            <HelpTip label="Soal pencarian harian">
              Tiap pagi (06:30 WIB) Bloom mencari lowongan, beasiswa, dan program baru sesuai fokus
              di sini, lalu menambahkannya ke Career radar-mu. Ringkasan CV dipakai untuk membuat
              draf surat lamaran. Bloom tidak pernah melamar atas namamu.
            </HelpTip>
          </h2>
          <label className="extra-nutrient-label">Fokus pencarian</label>
          <textarea className="profile-textarea" rows={3} maxLength={500} value={careerDraft.focus}
            placeholder={role === "kid" ? "mis. beasiswa SMP/SMA, olimpiade sains, lomba coding pelajar" : "mis. remote Machine Learning Engineer, beasiswa S2 data science"}
            onChange={(e) => setCareerDraft((d) => ({ ...d, focus: e.target.value }))} />
          <label className="extra-nutrient-label">Jenis</label>
          <div className="choice-row">
            {CAREER_KINDS.map((k) => {
              const on = careerDraft.kinds.includes(k);
              return (
                <button key={k} type="button" className={`choice-btn ${on ? "active" : ""}`}
                  onClick={() => setCareerDraft((d) => ({ ...d, kinds: on ? d.kinds.filter((x) => x !== k) : [...d.kinds, k] }))}>
                  {CAREER_KIND_LABEL[k]}
                </button>
              );
            })}
          </div>
          <label className="extra-nutrient-label">Lokasi</label>
          <input className="profile-input" type="text" maxLength={200} value={careerDraft.locations}
            placeholder="mis. Indonesia, remote APAC/EU"
            onChange={(e) => setCareerDraft((d) => ({ ...d, locations: e.target.value }))} />
          <label className="extra-nutrient-label">Ringkasan CV (untuk draf surat lamaran)</label>
          <textarea className="profile-textarea" rows={4} maxLength={2000} value={careerDraft.cv_summary}
            placeholder="Pengalaman, pendidikan, pencapaian utama…"
            onChange={(e) => setCareerDraft((d) => ({ ...d, cv_summary: e.target.value }))} />
          <div className="manual-form-actions">
            <button className="manual-form-save" onClick={saveCareer} disabled={careerSaving}>{careerSaving ? "Menyimpan…" : "Simpan preferensi"}</button>
          </div>
          {careerMsg && <p className="format-hint">{careerMsg}</p>}
        </div>
      </div>
      )}
    </div>
  );
}
