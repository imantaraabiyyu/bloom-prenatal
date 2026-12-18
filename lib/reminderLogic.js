// Pure reminder decision logic (no I/O) so the cron route stays thin and this stays testable.

// Sets hold user_ids that already have today's entry.
export function pickMissing(mealUserIds, vitaminUserIds, userId) {
  return {
    missingMeal: !mealUserIds.has(userId),
    missingVitamin: !vitaminUserIds.has(userId),
  };
}

// profiles.name is optional, so fall back to a generic greeting.
export function greet(name, label) {
  return name ? `${label}, ${name}!` : `${label}!`;
}

// Space-joined, not newline-joined: push bodies don't reliably render multi-line text.
export const KICK_REMINDER_LEAD = "Belum hitung tendangan si kecil hari ini.";
export const KICK_REMINDER_CLAUSE = "👣 Jangan lupa hitung tendangan si kecil (minimal 10 gerakan dalam 2 jam).";

export function buildReminderBody({ missingMeal, missingVitamin, nudge, name, limitWarning, missingKick = false }) {
  let lead;
  const kickOnly = missingKick && !missingMeal && !missingVitamin;
  if (kickOnly) {
    lead = KICK_REMINDER_LEAD;
  } else if (missingMeal && missingVitamin) {
    lead = "Belum catat menu & minum vitamin hari ini.";
  } else if (missingMeal) {
    lead = "Belum catat menu hari ini.";
  } else if (missingVitamin) {
    lead = "Belum minum vitamin hari ini.";
  } else {
    lead = "Semua sudah tercatat hari ini!";
  }
  const prefixed = name ? `Hai ${name}, ${lead.charAt(0).toLowerCase()}${lead.slice(1)}` : lead;
  let base = nudge ? `${prefixed} ${nudge}` : prefixed;
  if (missingKick && !kickOnly) base = `${base} ${KICK_REMINDER_CLAUSE}`;
  return limitWarning ? `${base} ${limitWarning}` : base;
}

// Shares exceededLimitLabels with the Dashboard banner so "exceeded" can't drift.
export function buildLimitWarningClause(exceededLabels) {
  if (!exceededLabels || exceededLabels.length === 0) return "";
  return `⚠️ Sudah melebihi batas harian ${exceededLabels.join(", ")} hari ini — coba dikurangi dulu ya.`;
}

// Static weigh-in line; the route passes it when there's no weight log in 7 days.
export const WEIGHT_NUDGE_TEXT = "📏 Belum catat berat badan 7 hari terakhir — yuk timbang & catat di Dashboard.";

// Morning slot (07:00 WIB, unconditional).
export function buildMorningBody({ name, nudge, weightNudge, careerClause }) {
  const base = `${greet(name, "Pagi")} ${nudge}`.trim();
  return [base, weightNudge, careerClause].filter(Boolean).join(" ");
}

// Career radar runs at 06:30 WIB, before the morning slot.
export function buildCareerClause(newCount) {
  if (!newCount || newCount <= 0) return "";
  return `💼 ${newCount} peluang baru di Career radar hari ini.`;
}

// Lunch slot (12:00 WIB) is sent even if a meal is already logged.
export function buildLunchBody({ name, mealFact }) {
  return `${greet(name, "Siang")} Waktunya makan siang — jangan lupa dicatat di Bloom ya. ${mealFact}`.trim();
}

// Night slot (21:30 WIB, unconditional).
export function buildNightBody({ name, nudge }) {
  return `${greet(name, "Malam")} Waktunya istirahat, jangan begadang ya. ${nudge}`.trim();
}

// Generic safety net when Gemini is unavailable; trimester-specific facts are Gemini's job.
export const FALLBACK_NUDGES = [
  "Kamu sedang melakukan hal luar biasa untuk si kecil 🌸",
  "Satu langkah kecil hari ini, tumbuh kembang yang besar untuknya.",
  "Jangan lupa istirahat cukup — tubuhmu sedang bekerja keras.",
  "Air putih yang cukup bikin kamu dan si kecil sama-sama nyaman.",
  "Kamu boleh capek, dan itu wajar. Pelan-pelan saja.",
  "Setiap ibu hamil punya ritmenya sendiri — kamu tidak perlu terburu-buru.",
  "Gerakan kecil si kecil hari ini juga bagian dari ceritamu.",
  "Minta bantuan itu bukan tanda lemah, itu tanda sayang ke diri sendiri.",
  "Tubuh ibu hamil memompa hampir 50% lebih banyak darah dari biasanya.",
  "Indra penciuman bayi mulai berkembang sejak trimester kedua.",
  "Detak jantung bayi bisa mulai terdengar lewat USG sekitar minggu ke-6.",
  "Kulit bayi dilapisi vernix caseosa, lapisan lilin alami pelindung di dalam rahim.",
  "Kamu tidak harus sempurna hari ini — cukup hadir untuk dirimu dan si kecil.",
  "Momen tenang sejenak juga bentuk perawatan diri yang penting.",
  "Setiap centang kecil di checklist Bloom adalah bentuk sayang untuk si kecil.",
  "Perutmu yang membesar adalah bukti nyata kehidupan baru sedang tumbuh.",
];

function pickFromBank(bank, seed) {
  let hash = 0;
  const s = String(seed || "");
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return bank[Math.abs(hash) % bank.length];
}

// Same seed, same line: retried cron runs or multiple devices get one message per day.
export function pickFallbackNudge(seed, mode = "prenatal") {
  return pickFromBank(FALLBACK_NUDGES_BY_MODE[mode] || FALLBACK_NUDGES, seed);
}

export const FALLBACK_NUDGES_LACTATION = [
  "Menyusui itu kerja keras — kamu hebat sudah sejauh ini 🌸",
  "Jangan lupa minum air putih tiap kali menyusui, ya.",
  "Istirahat sebentar saat si kecil tidur itu bukan malas, itu perlu.",
  "Tubuh ibu menyusui butuh energi ekstra — makan cukup itu bagian dari merawat si kecil.",
  "Minta bantuan keluarga itu wajar, kamu tidak harus melakukan semuanya sendiri.",
  "Setiap ibu dan bayi punya ritme menyusuinya sendiri — pelan-pelan saja.",
];

export const FALLBACK_NUDGES_REGULAR = [
  "Satu kebiasaan kecil yang konsisten lebih berarti dari perubahan besar sesaat 🌱",
  "Air putih yang cukup bikin badan lebih segar dan fokus.",
  "Sayur dan buah warna-warni di piring = gizi yang lebih lengkap.",
  "Tidur cukup juga bagian dari pola hidup sehat, lho.",
  "Gerak sedikit hari ini — jalan kaki 10 menit pun sudah bagus.",
  "Sarapan yang baik bantu energi tetap stabil sampai siang.",
  "Makan bareng keluarga itu momen sehat untuk badan dan hati.",
];

export const FALLBACK_NUDGES_BY_MODE = {
  prenatal: FALLBACK_NUDGES,
  lactation: FALLBACK_NUDGES_LACTATION,
  regular: FALLBACK_NUDGES_REGULAR,
};

// Lunch fallback when generateMealFact is unavailable: nutrition needs, not general facts.
export const MEAL_FACT_FALLBACKS = [
  "Kebutuhan protein ibu hamil naik jadi sekitar 71g/hari — telur, tahu, tempe, ikan semua hitung.",
  "Zat besi penting banget trimester ini — bayam, hati ayam, atau daging merah bisa bantu cukupi.",
  "Kalsium bukan cuma buat tulang bayi, tapi juga jaga tulang & gigi kamu tetap kuat.",
  "Folat/asam folat bantu perkembangan otak dan saraf bayi — sayuran hijau sumber yang bagus.",
  "Cairan yang cukup (minimal 8 gelas/hari) bantu cegah dehidrasi dan kram di kehamilan.",
  "Serat dari sayur, buah, dan biji-bijian bantu pencernaan tetap lancar selama hamil.",
  "DHA dari ikan berlemak seperti salmon bantu perkembangan otak bayi.",
  "Porsi kecil tapi sering bisa lebih nyaman di perut dibanding makan besar sekaligus.",
  "Vitamin D bantu penyerapan kalsium — sinar matahari pagi dan telur bisa bantu cukupi.",
  "Camilan sehat seperti kacang atau buah potong tetap dihitung sebagai asupan gizi harian, lho.",
];

export const MEAL_FACT_FALLBACKS_LACTATION = [
  "Ibu menyusui butuh sekitar 330 kkal ekstra/hari di 6 bulan pertama (AKG 2019).",
  "Kebutuhan cairan ibu menyusui naik sekitar 800 ml/hari — siapkan botol minum di dekatmu.",
  "Protein tambahan untuk ibu menyusui bisa dari telur, tempe, tahu, ikan, atau ayam.",
  "Kalsium tetap penting saat menyusui — susu, ikan teri, dan tahu sumber yang bagus.",
  "Ikan berlemak seperti kembung atau salmon menyumbang DHA yang ikut ke ASI.",
  "Kafein ikut masuk ke ASI — cukup 1–2 cangkir kopi sehari saja.",
];

export const MEAL_FACT_FALLBACKS_REGULAR = [
  "Isi Piringku: setengah piring sayur & buah, setengah lagi makanan pokok & lauk.",
  "Batasi gula maksimal 4 sendok makan sehari (50 g) — termasuk dari minuman manis.",
  "Garam cukup 1 sendok teh per hari — makanan kemasan sering sudah tinggi natrium.",
  "Protein dari tempe dan tahu sama bergunanya dengan dari daging untuk tumbuh kembang.",
  "Serat dari sayur, buah, dan biji-bijian bikin kenyang lebih lama.",
  "Air putih lebih baik dari minuman manis untuk menemani makan siang.",
  "Kalsium dari susu, ikan teri, atau sayuran hijau bantu tulang tetap kuat.",
];

export const MEAL_FACT_FALLBACKS_BY_MODE = {
  prenatal: MEAL_FACT_FALLBACKS,
  lactation: MEAL_FACT_FALLBACKS_LACTATION,
  regular: MEAL_FACT_FALLBACKS_REGULAR,
};

export function pickMealFactFallback(seed, mode = "prenatal") {
  return pickFromBank(MEAL_FACT_FALLBACKS_BY_MODE[mode] || MEAL_FACT_FALLBACKS, seed);
}

// Kept pure so the route's totals logic is testable without mocking Gemini/Supabase/push.
export function sumReminderResults(results) {
  return (results || []).reduce(
    (totals, r) => ({
      sent: totals.sent + (r?.sent || 0),
      pruned: totals.pruned + (r?.pruned || 0),
      skipped: totals.skipped + (r?.skipped || 0),
      emailed: totals.emailed + (r?.emailed || 0),
    }),
    { sent: 0, pruned: 0, skipped: 0, emailed: 0 }
  );
}
