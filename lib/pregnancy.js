// Gestational-age math from HPHT (first day of last period); derived, never stored.

// Naegele's rule: HPL = HPHT + 280 hari (40 minggu).
export const HPL_OFFSET_DAYS = 280;
export const FULL_TERM_WEEKS = 40;

export function addDays(iso, days) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function daysBetween(fromIso, toIso) {
  const a = new Date(fromIso + "T00:00:00");
  const b = new Date(toIso + "T00:00:00");
  return Math.round((b - a) / 86400000);
}

// HPL = Hari Perkiraan Lahir (estimated due date).
export function computeHPL(hpht) {
  return hpht ? addDays(hpht, HPL_OFFSET_DAYS) : null;
}

// For when a doctor gives the HPL (from USG) instead of HPHT.
export function computeHPHTFromHPL(hpl) {
  return hpl ? addDays(hpl, -HPL_OFFSET_DAYS) : null;
}

// Null for a missing or future HPHT.
export function computeGestationalAge(hpht, todayIso) {
  if (!hpht) return null;
  const totalDays = daysBetween(hpht, todayIso);
  if (totalDays < 0) return null;
  return { totalDays, weeks: Math.floor(totalDays / 7), days: totalDays % 7 };
}

export function formatGestationalAge(ga) {
  if (!ga) return "—";
  return `${ga.weeks} minggu ${ga.days} hari`;
}

export function trimesterForWeeks(weeks) {
  if (weeks < 14) return "t1";
  if (weeks < 28) return "t2";
  return "t3";
}

// Derived per viewed date (not today); falls back to t1 without or before HPHT.
export function trimesterForDate(hpht, dateIso) {
  const ga = computeGestationalAge(hpht, dateIso);
  return ga ? trimesterForWeeks(ga.weeks) : "t1";
}

export function gestationalProgressPct(ga) {
  if (!ga) return 0;
  return Math.min(100, (ga.totalDays / (FULL_TERM_WEEKS * 7)) * 100);
}

export function formatDateID(iso) {
  if (!iso) return "—";
  return new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}
