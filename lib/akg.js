// Default daily nutrient targets/limits for the non-pregnancy nutrition
// modes ("regular" and "lactation"), plus the per-member "nutrition
// context" every goal lookup reads through (see lib/nutrition.js's
// resolveEffectiveGoals / defaultGoalsForContext).
//
// Floor-type targets are copied from Indonesia's official AKG table:
// Permenkes RI No. 28 Tahun 2019 tentang Angka Kecukupan Gizi yang
// Dianjurkan untuk Masyarakat Indonesia, Lampiran I —
//   Tabel 1 (energi, protein, serat, air), Tabel 2 (vitamin D, vitamin K,
//   folat), Tabel 3 (kalsium, besi), including the "Menyusui (+an)" rows.
// (Read from the published PDF, peraturan.bpk.go.id/Download/129886.)
//
// Prenatal mode does NOT use this file — it keeps Bloom's original
// TARGETS/LIMITS in lib/nutrition.js unchanged.

import { trimesterForDate } from "@/lib/pregnancy";

// [minAge, maxAge] inclusive, in whole years. Children 1–9 aren't split by sex in AKG.
// Keys match lib/nutrition.js's NUTRIENT_ORDER (minus dha_mg, which AKG doesn't cover).
const ROW = (calories, protein_g, fiber_g, water_ml, calcium_mg, iron_mg, folate_mcg, vitamin_d_mcg, vitamin_k_mcg) =>
  ({ calories, protein_g, fiber_g, water_ml, calcium_mg, iron_mg, folate_mcg, vitamin_d_mcg, vitamin_k_mcg });

export const AKG_2019 = {
  child: [
    { min: 1, max: 3, ...ROW(1350, 20, 19, 1150, 650, 7, 160, 15, 15) },
    { min: 4, max: 6, ...ROW(1400, 25, 20, 1450, 1000, 10, 200, 15, 20) },
    { min: 7, max: 9, ...ROW(1650, 40, 23, 1650, 1000, 10, 300, 15, 25) },
  ],
  male: [
    { min: 10, max: 12, ...ROW(2000, 50, 28, 1850, 1200, 8, 400, 15, 35) },
    { min: 13, max: 15, ...ROW(2400, 70, 34, 2100, 1200, 11, 400, 15, 55) },
    { min: 16, max: 18, ...ROW(2650, 75, 37, 2300, 1200, 11, 400, 15, 55) },
    { min: 19, max: 29, ...ROW(2650, 65, 37, 2500, 1000, 9, 400, 15, 65) },
    { min: 30, max: 49, ...ROW(2550, 65, 36, 2500, 1000, 9, 400, 15, 65) },
    { min: 50, max: 64, ...ROW(2150, 65, 30, 2500, 1200, 9, 400, 15, 65) },
    { min: 65, max: 80, ...ROW(1800, 64, 25, 1800, 1200, 9, 400, 20, 65) },
    { min: 81, max: Infinity, ...ROW(1600, 64, 22, 1600, 1200, 9, 400, 20, 65) },
  ],
  female: [
    { min: 10, max: 12, ...ROW(1900, 55, 27, 1850, 1200, 8, 400, 15, 35) },
    { min: 13, max: 15, ...ROW(2050, 65, 29, 2100, 1200, 15, 400, 15, 55) },
    { min: 16, max: 18, ...ROW(2100, 65, 29, 2150, 1200, 15, 400, 15, 55) },
    { min: 19, max: 29, ...ROW(2250, 60, 32, 2350, 1000, 18, 400, 15, 55) },
    { min: 30, max: 49, ...ROW(2150, 60, 30, 2350, 1000, 18, 400, 15, 55) },
    { min: 50, max: 64, ...ROW(1800, 60, 25, 2350, 1200, 8, 400, 15, 55) },
    { min: 65, max: 80, ...ROW(1550, 58, 22, 1550, 1200, 8, 400, 20, 55) },
    { min: 81, max: Infinity, ...ROW(1400, 58, 20, 1400, 1200, 8, 400, 20, 55) },
  ],
};

// "Menyusui (+an)" — added on top of the mother's own age/sex row.
// 6 bln pertama = baby 0–5 months, 6 bln kedua = baby 6–11 months.
export const AKG_2019_LACTATION_ADD = {
  first6: ROW(330, 20, 5, 800, 200, 0, 100, 0, 0),
  second6: ROW(400, 15, 6, 650, 200, 0, 100, 0, 0),
};

// dha_mg isn't in AKG. Regular mode uses the FAO/WHO 2010 (Fats and fatty
// acids in human nutrition) EPA+DHA guidance by age; lactation keeps the
// 200 mg/day DHA that Bloom already uses for pregnancy (same FAO report's
// figure for pregnant/lactating women).
export function dhaDefault(ageYears, mode) {
  if (mode === "lactation") return 200;
  if (ageYears == null) return 250;
  if (ageYears <= 3) return 150;
  if (ageYears <= 6) return 200;
  return 250;
}

// Ceiling-type ("batas harian") defaults for regular/lactation mode.
// - sugar_g: 50 g/day for adults (Kemenkes GGL, Permenkes 30/2013); 25 g/day
//   under 19 (AHA/WHO guidance for children).
// - sodium_mg: 2000 mg/day for 13+ (Kemenkes GGL / WHO); lower for younger
//   children per the NASEM 2019 chronic-disease-risk-reduction levels
//   (1–3: 1200, 4–9: 1500, 10–12: 1800).
// - cholesterol_mg: 300 mg/day (same soft advisory number prenatal uses).
// - saturated_fat_g: <10% of the member's AKG energy (WHO), 9 kcal/g, rounded.
// - caffeine_mg: 400 mg/day adults (EFSA/FDA), 200 mg/day breastfeeding,
//   about 3 mg/kg/day for under-19s (EFSA) using AKG's reference weights.
const CHILD_REF_WEIGHT_KG = { 3: 13, 6: 19, 9: 27, 12: 37, 15: 49, 18: 56 };
export function limitDefaults(ageYears, energyKcal, mode) {
  const age = ageYears ?? 30;
  const sodium_mg = age <= 3 ? 1200 : age <= 9 ? 1500 : age <= 12 ? 1800 : 2000;
  const sugar_g = age < 19 ? 25 : 50;
  const saturated_fat_g = Math.round((energyKcal * 0.1) / 9);
  let caffeine_mg = 400;
  if (mode === "lactation") caffeine_mg = 200;
  else if (age < 19) {
    const bracket = [3, 6, 9, 12, 15, 18].find((b) => age <= b) || 18;
    caffeine_mg = Math.round((CHILD_REF_WEIGHT_KG[bracket] * 3) / 5) * 5;
  }
  return { sugar_g, sodium_mg, cholesterol_mg: 300, saturated_fat_g, caffeine_mg };
}

// Whole years between birthDate and todayIso (YYYY-MM-DD), or null.
export function ageInYears(birthDate, todayIso) {
  if (!birthDate || !todayIso) return null;
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ty, tm, td] = todayIso.split("-").map(Number);
  if (!by || !ty) return null;
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age < 0 ? null : age;
}

// Whole months between startIso and todayIso, or null.
export function monthsBetween(startIso, todayIso) {
  if (!startIso || !todayIso) return null;
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ty, tm, td] = todayIso.split("-").map(Number);
  let months = (ty - sy) * 12 + (tm - sm);
  if (td < sd) months -= 1;
  return months < 0 ? null : months;
}

// Fallbacks when a member hasn't filled in birth date / sex yet: parents
// default to the 30–49 row, kids to 10–12; unknown sex uses the female row
// (the lower energy figure — a conservative default). The Profile page
// nudges members to fill both in.
function resolveAgeSex({ ageYears, sex, role }) {
  const age = ageYears ?? (role === "kid" ? 11 : 35);
  const resolvedSex = sex || (role === "dad" ? "male" : "female");
  return { age, sex: resolvedSex };
}

export function akgRowFor({ ageYears, sex, role } = {}) {
  const { age, sex: s } = resolveAgeSex({ ageYears, sex, role });
  const a = Math.max(1, age);
  const table = a <= 9 ? AKG_2019.child : AKG_2019[s === "male" ? "male" : "female"];
  return table.find((r) => a >= r.min && a <= r.max) || table[table.length - 1];
}

// Default { [nutrientKey]: number } for regular / lactation mode — every
// floor-type key (incl. dha_mg) and every ceiling-type key.
export function akgDefaults({ ageYears, sex, role, mode = "regular", lactationMonths = null } = {}) {
  const row = akgRowFor({ ageYears, sex: mode === "lactation" ? "female" : sex, role });
  const { min, max, ...base } = row;
  const targets = { ...base };
  if (mode === "lactation") {
    const add = (lactationMonths ?? 0) < 6 ? AKG_2019_LACTATION_ADD.first6 : AKG_2019_LACTATION_ADD.second6;
    Object.keys(add).forEach((k) => { targets[k] += add[k]; });
  }
  const { age } = resolveAgeSex({ ageYears, sex, role });
  targets.dha_mg = dhaDefault(ageYears == null ? null : age, mode);
  return { ...targets, ...limitDefaults(age, targets.calories, mode) };
}

// One place that turns a member's profile (+ role) into the context the
// goal lookups need. `dateIso` is the date being viewed (prenatal trimester
// follows it, like the Dashboard always has); `todayIso` is "now" for age.
export function nutritionContextFor(profile, role, dateIso, todayIso = dateIso) {
  const mode = profile?.nutrition_mode || "prenatal";
  return {
    mode,
    trimester: trimesterForDate(profile?.hpht || null, dateIso),
    ageYears: ageInYears(profile?.birth_date || null, todayIso),
    sex: profile?.sex || null,
    role: role || null,
    lactationMonths: monthsBetween(profile?.lactation_start || null, todayIso),
  };
}
