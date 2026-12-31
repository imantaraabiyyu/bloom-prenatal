// BMI + IOM 2009 pregnancy weight-gain guidance (singleton pregnancies only).

export function computeBMI(weightKg, heightCm) {
  const w = Number(weightKg);
  const h = Number(heightCm);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const heightM = h / 100;
  return w / (heightM * heightM);
}

// WHO categories; boundary goes up. Feed PRE-pregnancy weight only, never a weight_logs row.
export function bmiCategory(bmi) {
  if (bmi == null || !Number.isFinite(bmi)) return null;
  if (bmi < 18.5) return "underweight";
  if (bmi < 25) return "normal";
  if (bmi < 30) return "overweight";
  return "obese";
}

export const BMI_CATEGORY_META = {
  underweight: { label: "Kurus", color: "#7FA9C7" },
  normal: { label: "Normal", color: "#8FAE8B" },
  overweight: { label: "Gemuk", color: "#E3B65E" },
  obese: { label: "Obesitas", color: "#C77B7B" },
};

// IOM 2009 total gain for a singleton pregnancy, kg, by pre-pregnancy BMI category.
export const TOTAL_GAIN_RANGE_KG = {
  underweight: [12.5, 18],
  normal: [11.5, 16],
  overweight: [7, 11.5],
  obese: [5, 9],
};

// IOM per-week gain rate for the 2nd+3rd trimester (week 14 onward), kg/week.
export const WEEKLY_GAIN_RATE_KG_T2T3 = {
  underweight: [0.44, 0.58],
  normal: [0.35, 0.5],
  overweight: [0.23, 0.33],
  obese: [0.17, 0.27],
};

// Flat IOM 1st-trimester allowance for every category; ranges diverge after week 13.
export const T1_GAIN_RANGE_KG = [0.5, 2];
export const T1_END_WEEK = 13;

// Weeks 0–13 interpolate toward the T1 allowance, then add the weekly rate; null if no BMI.
export function expectedGainRangeAtWeek(category, weeks) {
  const rate = WEEKLY_GAIN_RATE_KG_T2T3[category];
  if (!rate) return null;
  const w = Math.max(0, Number(weeks) || 0);
  if (w <= T1_END_WEEK) {
    const frac = w / T1_END_WEEK;
    return { minKg: T1_GAIN_RANGE_KG[0] * frac, maxKg: T1_GAIN_RANGE_KG[1] * frac };
  }
  const extraWeeks = w - T1_END_WEEK;
  return {
    minKg: T1_GAIN_RANGE_KG[0] + extraWeeks * rate[0],
    maxKg: T1_GAIN_RANGE_KG[1] + extraWeeks * rate[1],
  };
}

// Boundary values count as "within".
export function gainStatusForWeek(actualGainKg, expectedRange) {
  if (!expectedRange) return null;
  const g = Number(actualGainKg);
  if (!Number.isFinite(g)) return null;
  if (g < expectedRange.minKg) return "below";
  if (g > expectedRange.maxKg) return "above";
  return "within";
}

export const GAIN_STATUS_META = {
  within: { label: "Sesuai target", color: "#8FAE8B" },
  below: { label: "Di bawah target", color: "#E3B65E" },
  above: { label: "Di atas target", color: "#C77B7B" },
};

// Last entry per month vs the previous data month (or pre-preg weight); no baseline = omitted.
export function computeMonthlyGain(weightRows, prePregWeightKg) {
  const lastOfMonth = {};
  (weightRows || []).forEach((r) => {
    if (!r?.date) return;
    const month = r.date.slice(0, 7);
    if (!lastOfMonth[month] || r.date > lastOfMonth[month].date) lastOfMonth[month] = r;
  });
  const months = Object.keys(lastOfMonth).sort();
  const result = [];
  const basePrePreg = Number(prePregWeightKg);
  let prevWeight = Number.isFinite(basePrePreg) && basePrePreg > 0 ? basePrePreg : null;
  months.forEach((month) => {
    const weight = Number(lastOfMonth[month].weight_kg);
    if (prevWeight != null && Number.isFinite(weight)) {
      result.push({ month, gainKg: weight - prevWeight });
    }
    prevWeight = Number.isFinite(weight) ? weight : prevWeight;
  });
  return result;
}
