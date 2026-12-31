// AKG 2019 (Permenkes 28/2019, Lampiran I) defaults for regular/lactation, not prenatal.

import { trimesterForDate } from "@/lib/pregnancy";

// Ages inclusive; kids 1–9 aren't split by sex; keys follow NUTRIENT_ORDER minus dha_mg.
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

// Menyusui (+an) added to the mother's row: first6 = baby 0–5 months, second6 = 6–11.
export const AKG_2019_LACTATION_ADD = {
  first6: ROW(330, 20, 5, 800, 200, 0, 100, 0, 0),
  second6: ROW(400, 15, 6, 650, 200, 0, 100, 0, 0),
};

// DHA isn't in AKG: FAO/WHO 2010 EPA+DHA by age; lactation keeps prenatal's 200 mg.
export function dhaDefault(ageYears, mode) {
  if (mode === "lactation") return 200;
  if (ageYears == null) return 250;
  if (ageYears <= 3) return 150;
  if (ageYears <= 6) return 200;
  return 250;
}

// Limits: Kemenkes GGL, NASEM 2019 (kid sodium), WHO sat fat <10% kcal, EFSA caffeine.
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

export function ageInYears(birthDate, todayIso) {
  if (!birthDate || !todayIso) return null;
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ty, tm, td] = todayIso.split("-").map(Number);
  if (!by || !ty) return null;
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age < 0 ? null : age;
}

export function monthsBetween(startIso, todayIso) {
  if (!startIso || !todayIso) return null;
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ty, tm, td] = todayIso.split("-").map(Number);
  let months = (ty - sy) * 12 + (tm - sm);
  if (td < sd) months -= 1;
  return months < 0 ? null : months;
}

// Missing data: parents use the 30–49 row, kids 10–12, unknown sex female (lower energy).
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

// dateIso drives the prenatal trimester; todayIso drives age.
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
