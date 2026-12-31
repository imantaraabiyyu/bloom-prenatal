import { akgDefaults } from "@/lib/akg";

// Prenatal targets: DHA ~200mg (WHO), vitamin K 90mcg (NIH ODS AI); only calories vary.
export const TARGETS = {
  t1: { calories: 1800, protein_g: 71, iron_mg: 27, calcium_mg: 1000, folate_mcg: 600, vitamin_d_mcg: 15, fiber_g: 28, water_ml: 2300, dha_mg: 200, vitamin_k_mcg: 90 },
  t2: { calories: 2200, protein_g: 71, iron_mg: 27, calcium_mg: 1000, folate_mcg: 600, vitamin_d_mcg: 15, fiber_g: 28, water_ml: 2300, dha_mg: 200, vitamin_k_mcg: 90 },
  t3: { calories: 2400, protein_g: 71, iron_mg: 27, calcium_mg: 1000, folate_mcg: 600, vitamin_d_mcg: 15, fiber_g: 28, water_ml: 2300, dha_mg: 200, vitamin_k_mcg: 90 },
};

export const NUTRIENT_META = {
  calories: { label: "Kalori", unit: "kkal", color: "#E3B65E" },
  protein_g: { label: "Protein", unit: "g", color: "#C97B63" },
  iron_mg: { label: "Zat besi", unit: "mg", color: "#9C6ADE" },
  calcium_mg: { label: "Kalsium", unit: "mg", color: "#7FA9C7" },
  folate_mcg: { label: "Folat", unit: "mcg", color: "#8FAE8B" },
  vitamin_d_mcg: { label: "Vitamin D", unit: "mcg", color: "#E0956B" },
  fiber_g: { label: "Serat", unit: "g", color: "#B98BC9" },
  water_ml: { label: "Cairan", unit: "ml", color: "#6FB8C4" },
  dha_mg: { label: "DHA", unit: "mg", color: "#C48B6B" },
  vitamin_k_mcg: { label: "Vitamin K", unit: "mcg", color: "#5C8A6E" },
};

export const NUTRIENT_ORDER = [
  "calories", "protein_g", "iron_mg", "calcium_mg",
  "folate_mcg", "vitamin_d_mcg", "fiber_g", "water_ml",
  "dha_mg", "vitamin_k_mcg",
];

// Shared 3-tier status so a color means the same thing everywhere.
export const STATUS_TIERS = [
  { min: 85, key: "good", label: "Tercukupi", color: "#8FAE8B" },
  { min: 60, key: "mid", label: "Hampir", color: "#E3B65E" },
  { min: 0, key: "low", label: "Kurang", color: "#C77B7B" },
];

export function statusForPct(pct) {
  return STATUS_TIERS.find((t) => pct >= t.min) || STATUS_TIERS[STATUS_TIERS.length - 1];
}

// ---- "batas harian" (daily upper limit) nutrients, kept apart from floor targets ----
export const LIMIT_ORDER = ["sugar_g", "sodium_mg", "cholesterol_mg", "saturated_fat_g", "caffeine_mg"];

export const LIMIT_META = {
  sugar_g: { label: "Gula", unit: "g", color: "#C77B7B" },
  sodium_mg: { label: "Natrium", unit: "mg", color: "#9C6ADE" },
  cholesterol_mg: { label: "Kolesterol", unit: "mg", color: "#E0956B" },
  saturated_fat_g: { label: "Lemak jenuh", unit: "g", color: "#B98BC9" },
  caffeine_mg: { label: "Kafein", unit: "mg", color: "#7FA9C7" },
};

// Sources: AHA sugar, US/WHO sodium, soft cholesterol cap, NHS sat fat, ACOG/WHO caffeine.
export const LIMITS = {
  sugar_g: 25,
  sodium_mg: 2300,
  cholesterol_mg: 300,
  saturated_fat_g: 20,
  caffeine_mg: 200,
};

// Ceiling-type tiers: low % = good.
export const LIMIT_STATUS_TIERS = [
  { max: 70, key: "safe", label: "Aman", color: "#8FAE8B" },
  { max: 100, key: "near", label: "Mendekati batas", color: "#E3B65E" },
  { max: Infinity, key: "over", label: "Melebihi batas", color: "#C77B7B" },
];

export function limitStatusForPct(pct) {
  return LIMIT_STATUS_TIERS.find((t) => pct <= t.max) || LIMIT_STATUS_TIERS[LIMIT_STATUS_TIERS.length - 1];
}

// goalType is per-user, so pick the tier direction from it, not from list membership.
export function statusForGoal(pct, goalType) {
  return goalType === "max" ? limitStatusForPct(pct) : statusForPct(pct);
}

// Single source of truth for "exceeded" (Dashboard banner + dinner reminder).
export function exceededGoalLabels(totals, effectiveGoals) {
  return Object.entries(effectiveGoals || {})
    .filter(([key, goal]) => goal.goalType === "max" && (totals?.[key] || 0) > goal.targetValue)
    .map(([, goal]) => goal.label);
}

export function computeActiveLimitNutrients(rows) {
  const present = {};
  rows.forEach((r) => LIMIT_ORDER.forEach((n) => { if (r[n] != null) present[n] = true; }));
  return LIMIT_ORDER.filter((n) => present[n]);
}

// Per-user sums for the cron route, which processes every subscriber in one batch.
export function groupLimitTotalsByUser(rows, keys = LIMIT_ORDER) {
  const byUser = {};
  (rows || []).forEach((r) => {
    const uid = r.user_id;
    if (!uid) return;
    if (!byUser[uid]) { byUser[uid] = {}; keys.forEach((k) => { byUser[uid][k] = 0; }); }
    keys.forEach((k) => { if (r[k] != null) byUser[uid][k] += Number(r[k]) || 0; });
  });
  return byUser;
}

// Pass the same `keys` as groupLimitTotalsByUser so every key starts at 0.
export function mergeUserTotals(a, b, keys = LIMIT_ORDER) {
  const out = {};
  [a, b].forEach((totals) => {
    Object.entries(totals || {}).forEach(([uid, vals]) => {
      if (!out[uid]) { out[uid] = {}; keys.forEach((k) => { out[uid][k] = 0; }); }
      keys.forEach((k) => { out[uid][k] += vals?.[k] || 0; });
    });
  });
  return out;
}

// Only for building full rows; floor-only views stay on NUTRIENT_ORDER to avoid mixing %.
export const ALL_TRACKED_NUTRIENTS = [...NUTRIENT_ORDER, ...LIMIT_ORDER];

// NUTRIENT_ORDER and LIMIT_ORDER keys never overlap, so this merge is safe.
export const ALL_TRACKED_META = { ...NUTRIENT_META, ...LIMIT_META };

// ---- per-user goals: always read through resolveEffectiveGoals, not TARGETS/LIMITS ----

// Missing keys use context defaults; stored values ignore trimester; extra rows are custom.
export function resolveEffectiveGoals(goalRows, trimesterOrContext) {
  const defaults = defaultGoalsForContext(trimesterOrContext);
  const byKey = new Map((goalRows || []).map((g) => [g.nutrient_key, g]));
  const effective = {};
  ALL_TRACKED_NUTRIENTS.forEach((key) => {
    const row = byKey.get(key);
    if (row) {
      effective[key] = {
        label: row.label, unit: row.unit, goalType: row.goal_type,
        targetValue: Number(row.target_value), isCustom: false,
      };
    } else {
      effective[key] = {
        label: ALL_TRACKED_META[key].label,
        unit: ALL_TRACKED_META[key].unit,
        goalType: defaults[key].goalType,
        targetValue: defaults[key].targetValue,
        isCustom: false,
      };
    }
  });
  (goalRows || []).forEach((row) => {
    if (!ALL_TRACKED_NUTRIENTS.includes(row.nutrient_key)) {
      effective[row.nutrient_key] = {
        label: row.label, unit: row.unit, goalType: row.goal_type,
        targetValue: Number(row.target_value), isCustom: true,
      };
    }
  });
  return effective;
}

// Prenatal: TARGETS[trimester] + LIMITS; regular/lactation: AKG 2019 by age + sex.
export function defaultGoalsForContext(trimesterOrContext) {
  const ctx = typeof trimesterOrContext === "object" && trimesterOrContext !== null
    ? trimesterOrContext
    : { mode: "prenatal", trimester: trimesterOrContext };
  const mode = ctx.mode || "prenatal";
  const values = mode === "prenatal"
    ? { ...(TARGETS[ctx.trimester] || {}), ...LIMITS }
    : akgDefaults({ ageYears: ctx.ageYears, sex: ctx.sex, role: ctx.role, mode, lactationMonths: ctx.lactationMonths });
  const out = {};
  ALL_TRACKED_NUTRIENTS.forEach((key) => {
    out[key] = { goalType: LIMIT_ORDER.includes(key) ? "max" : "min", targetValue: values[key] };
  });
  return out;
}

// onlyUnedited keeps rows the member changed from the old default; custom rows never touched.
export function goalRowsToReseed(userId, existingRows, oldCtx, newCtx, { onlyUnedited = false } = {}) {
  const oldDefaults = defaultGoalsForContext(oldCtx);
  const byKey = new Map((existingRows || []).map((r) => [r.nutrient_key, r]));
  return buildGoalSeedRows(userId, newCtx).filter((row) => {
    const existing = byKey.get(row.nutrient_key);
    if (!existing) return true;
    const sameAsNew = existing.goal_type === row.goal_type && Number(existing.target_value) === Number(row.target_value);
    if (sameAsNew) return false;
    if (!onlyUnedited) return true;
    const old = oldDefaults[row.nutrient_key];
    return existing.goal_type === old.goalType && Number(existing.target_value) === Number(old.targetValue);
  });
}

export function buildGoalSeedRows(userId, trimesterOrContext) {
  const defaults = defaultGoalsForContext(trimesterOrContext);
  return ALL_TRACKED_NUTRIENTS.map((key) => ({
    user_id: userId,
    nutrient_key: key,
    label: ALL_TRACKED_META[key].label,
    unit: ALL_TRACKED_META[key].unit,
    goal_type: defaults[key].goalType,
    target_value: defaults[key].targetValue,
    is_custom: false,
  }));
}

// Ring vs limit bar is decided per user by goalType, so scan both lists together.
export function computeActiveTrackedNutrients(rows) {
  const present = {};
  rows.forEach((r) => ALL_TRACKED_NUTRIENTS.forEach((n) => { if (r[n] != null) present[n] = true; }));
  return ALL_TRACKED_NUTRIENTS.filter((n) => present[n]);
}

// Full-history scan for custom slugs (goal candidates); last-seen label/unit wins.
export function collectKnownExtraNutrientSlugs(rows) {
  const bySlug = new Map();
  (rows || []).forEach((row) => {
    Object.entries(row?.extra_nutrients || {}).forEach(([slug, info]) => {
      if (!info?.label) return;
      bySlug.set(slug, { slug, label: info.label, unit: info.unit || "" });
    });
  });
  return [...bySlug.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const LIMIT_ALIASES = {
  sugar: "sugar_g", sugar_g: "sugar_g", gula: "sugar_g",
  sodium: "sodium_mg", sodium_mg: "sodium_mg", natrium: "sodium_mg",
  cholesterol: "cholesterol_mg", cholesterol_mg: "cholesterol_mg", kolesterol: "cholesterol_mg",
  saturated_fat: "saturated_fat_g", saturated_fat_g: "saturated_fat_g", lemak_jenuh: "saturated_fat_g",
  caffeine: "caffeine_mg", caffeine_mg: "caffeine_mg", kafein: "caffeine_mg",
};

const MEAL_ALIASES = {
  date: "date", day: "date", meal: "meal", food: "meal", item: "meal", food_item: "meal",
  calories: "calories", kcal: "calories", energy_kcal: "calories", energy: "calories",
  protein: "protein_g", protein_g: "protein_g", iron: "iron_mg", iron_mg: "iron_mg",
  calcium: "calcium_mg", calcium_mg: "calcium_mg", folate: "folate_mcg", folic_acid: "folate_mcg",
  folate_mcg: "folate_mcg", folic_acid_mcg: "folate_mcg", vitamin_d: "vitamin_d_mcg",
  vitamin_d_mcg: "vitamin_d_mcg", vitamind: "vitamin_d_mcg", fiber: "fiber_g", fibre: "fiber_g",
  fiber_g: "fiber_g", water: "water_ml", water_ml: "water_ml", fluid_ml: "water_ml", fluids_ml: "water_ml",
  dha: "dha_mg", dha_mg: "dha_mg", vitamin_k: "vitamin_k_mcg", vitamin_k_mcg: "vitamin_k_mcg", vitk: "vitamin_k_mcg", vit_k: "vitamin_k_mcg",
  ...LIMIT_ALIASES,
};

const VIT_ALIASES = {
  name: "name", vitamin: "name", supplement: "name", product: "name",
  calories: "calories", kcal: "calories", protein: "protein_g", protein_g: "protein_g",
  iron: "iron_mg", iron_mg: "iron_mg", calcium: "calcium_mg", calcium_mg: "calcium_mg",
  folate: "folate_mcg", folic_acid: "folate_mcg", folate_mcg: "folate_mcg", folic_acid_mcg: "folate_mcg",
  vitamin_d: "vitamin_d_mcg", vitamin_d_mcg: "vitamin_d_mcg", vitamind: "vitamin_d_mcg",
  fiber: "fiber_g", fibre: "fiber_g", fiber_g: "fiber_g", water: "water_ml", water_ml: "water_ml",
  dha: "dha_mg", dha_mg: "dha_mg", vitamin_k: "vitamin_k_mcg", vitamin_k_mcg: "vitamin_k_mcg", vitk: "vitamin_k_mcg", vit_k: "vitamin_k_mcg",
  ...LIMIT_ALIASES,
};

export const SAMPLE_MEAL_CSV =
  "date,meal,calories,protein_g,iron_mg,calcium_mg,folate_mcg,vitamin_d_mcg,fiber_g,water_ml,dha_mg,vitamin_k_mcg,sugar_g,sodium_mg,cholesterol_mg,saturated_fat_g,caffeine_mg\n" +
  "2026-08-14,Bubur ayam dan telur rebus,380,18,2.0,90,60,1.0,3,300,50,5,2,620,180,3,0\n" +
  "2026-08-14,Ikan bakar dengan nasi dan bayam,610,34,3.1,220,110,2.5,5,350,600,140,1,540,70,2,0\n" +
  "2026-08-14,Susu dan buah pisang,260,9,0.4,220,15,1.0,2,250,0,3,18,90,10,2,0\n" +
  "2026-08-15,Nasi uduk dengan tempe orek,480,16,2.4,80,70,0.2,4,300,0,8,3,710,20,4,0\n" +
  "2026-08-15,Sup ayam dan sayur,420,26,2.8,90,90,0.3,5,400,15,35,4,580,60,1.5,0\n" +
  "2026-08-15,Yogurt dan kacang almond,240,12,0.6,200,20,0.2,2,150,0,2,15,60,5,1,0\n";

export const SAMPLE_VIT_CSV =
  "name,folate_mcg,iron_mg,calcium_mg,vitamin_d_mcg,dha_mg,vitamin_k_mcg,sugar_g,sodium_mg,cholesterol_mg,saturated_fat_g,caffeine_mg\n" +
  "Folamil Genio,1000,30,40,10,200,0,0,0,0,0,0\n" +
  "Cavit D3,0,0,500,3.3,0,0,0,60,0,0,0\n";

// Approximate label figures (see README); limit fields default to 0.
export const DEFAULT_VITAMINS = [
  { name: "Folamil Genio", calories: 0, protein_g: 0, iron_mg: 30, calcium_mg: 40, folate_mcg: 1000, vitamin_d_mcg: 10, fiber_g: 0, water_ml: 0, dha_mg: 200, vitamin_k_mcg: 0, sugar_g: 0, sodium_mg: 0, cholesterol_mg: 0, saturated_fat_g: 0, caffeine_mg: 0 },
  { name: "Cavit D3", calories: 0, protein_g: 0, iron_mg: 0, calcium_mg: 500, folate_mcg: 0, vitamin_d_mcg: 3.3, fiber_g: 0, water_ml: 0, dha_mg: 0, vitamin_k_mcg: 0, sugar_g: 0, sodium_mg: 0, cholesterol_mg: 0, saturated_fat_g: 0, caffeine_mg: 0 },
];

function splitCsvLine(line) {
  const out = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur); cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseGenericCsv(text, aliasMap, requiredKey) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const out = {};
    for (let j = 0; j < headers.length; j++) {
      const canon = aliasMap[headers[j]];
      if (!canon) continue;
      const raw = (cells[j] || "").trim();
      if (canon === "date" || canon === "meal" || canon === "name") {
        if (raw) out[canon] = raw;
      } else {
        const v = parseFloat(raw);
        if (!isNaN(v)) out[canon] = (out[canon] || 0) + v;
      }
    }
    if (out[requiredKey]) rows.push(out);
  }
  return rows;
}

export function parseMealCsv(text) { return parseGenericCsv(text, MEAL_ALIASES, "date"); }
export function parseVitaminCsv(text) { return parseGenericCsv(text, VIT_ALIASES, "name"); }

export function computeActiveNutrients(rows) {
  const present = {};
  rows.forEach((r) => NUTRIENT_ORDER.forEach((n) => { if (r[n] != null) present[n] = true; }));
  return NUTRIENT_ORDER.filter((n) => present[n]);
}

// ---- custom nutrients (extra_nutrients jsonb): informational only, no targets ----

// Stable key so "Zinc" and "zinc" aggregate; the original label is kept for display.
export function slugifyNutrientLabel(label) {
  return (label || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// Incomplete rows are dropped, not saved as zero; duplicate slugs keep the last one.
export function buildExtraNutrientsMap(rows) {
  const map = {};
  (rows || []).forEach((r) => {
    const label = (r?.label || "").trim();
    const value = parseFloat(r?.value);
    if (!label || isNaN(value)) return;
    const slug = slugifyNutrientLabel(label);
    if (!slug) return;
    map[slug] = { label, unit: (r?.unit || "").trim(), value };
  });
  return map;
}

// Mirrors the row the manual "Tambah vitamin" form builds.
export function vitaminItemToRow(item, userId) {
  const row = { user_id: userId, name: (item?.name || "").trim() || "Vitamin" };
  ALL_TRACKED_NUTRIENTS.forEach((n) => { row[n] = Number(item?.[n]) || 0; });
  row.extra_nutrients = buildExtraNutrientsMap(item?.extra_nutrients);
  return row;
}

// Sums custom nutrients across a day's checked vitamins.
export function mergeExtraNutrients(totals, extra) {
  Object.values(extra || {}).forEach((entry) => {
    if (!entry?.label) return;
    const slug = slugifyNutrientLabel(entry.label);
    if (!slug) return;
    const value = Number(entry.value) || 0;
    if (!totals[slug]) totals[slug] = { label: entry.label, unit: entry.unit || "", value: 0 };
    totals[slug].value += value;
  });
  return totals;
}

// Same date + meal name (trimmed, case-insensitive) counts as a duplicate.
function mealDedupeKey(r) {
  return `${(r.date || "").trim()}::${(r.meal || "").trim().toLowerCase()}`;
}

// Duplicates within the same batch count too.
export function dedupeMeals(existingRows, newRows) {
  const seen = new Set(existingRows.map(mealDedupeKey));
  const unique = [];
  let duplicateCount = 0;
  for (const r of newRows) {
    const key = mealDedupeKey(r);
    if (seen.has(key)) { duplicateCount++; continue; }
    seen.add(key);
    unique.push(r);
  }
  return { unique, duplicateCount };
}

// Sums floor and ceiling fields in one pass so callers don't scan meals twice.
export function groupMealsByDay(rows) {
  const byDay = {};
  rows.forEach((r) => {
    const key = r.date;
    if (!byDay[key]) byDay[key] = { date: key };
    ALL_TRACKED_NUTRIENTS.forEach((n) => { if (r[n] != null) byDay[key][n] = (byDay[key][n] || 0) + Number(r[n]); });
  });
  return byDay;
}

export function todayISO() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// Serverless hosts run on UTC, so ask for the user's timezone (default WIB) explicitly.
export function todayISOInTimeZone(tz = "Asia/Jakarta") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
