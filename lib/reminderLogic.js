// Pure decision logic for the daily meal/vitamin reminder — no I/O here on
// purpose (same "computed, not stored" philosophy as lib/nutrition.js /
// lib/pregnancy.js), so app/api/cron/reminders/route.js can stay a thin
// orchestrator and this logic can be unit-tested without a database, a
// service worker, or a Gemini call in the loop.

// `mealUserIds`/`vitaminUserIds` are Sets of user_id strings who already have
// today's entry (see the route for exactly how "today" and "checked=true
// only" are queried) — pickMissing just answers the two yes/no questions for
// one user against those sets.
export function pickMissing(mealUserIds, vitaminUserIds, userId) {
  return {
    missingMeal: !mealUserIds.has(userId),
    missingVitamin: !vitaminUserIds.has(userId),
  };
}

// Shared name-aware salutation for all 4 slots — falls back to a generic
// greeting when profiles.name hasn't been filled in (it's optional). `label`
// is the time-of-day word ("Pagi"/"Malam"/etc.) — kept separate from the
// slot-specific message that follows it in each build* function below.
export function greet(name, label) {
  return name ? `${label}, ${name}!` : `${label}!`;
}

// Builds the dinner-slot notification body (the meal/vitamin "missing"
// check). Callers should only call this when at least one of
// missingMeal/missingVitamin/limitWarning is truthy (the route skips sending
// entirely otherwise) — passed none of them, it still returns a sane (if
// unused) string rather than throwing, so a caller mistake fails loud in a
// test instead of at 19:00 in production. `name` is optional (see greet()
// above). `limitWarning` (optional): buildLimitWarningClause's output below —
// appended after the nudge in EVERY lead branch, including "Semua sudah
// tercatat hari ini!" (exactly the case this unlocks: fully logged, but over
// a daily limit). Space-joined, not newline-joined — push notification
// bodies don't reliably render multi-line text.
//
// `missingKick` (optional, mom in prenatal mode from week 28 with no kick
// counter session today — lib/kicks.js's needsKickReminder): when it's the
// only thing missing it becomes the lead line; otherwise KICK_REMINDER_CLAUSE
// is appended after the nudge. Left out/false, the body is exactly what it
// was before the kick counter existed.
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

// Deterministic, exact-math warning clause for the dinner slot — shared
// source of truth with the Dashboard's own warning banner
// (app/dashboard/page.js), both driven by lib/nutrition.js's
// exceededLimitLabels so "what counts as exceeded" can't drift between the
// two. Returns "" for an empty list (buildReminderBody then adds nothing).
export function buildLimitWarningClause(exceededLabels) {
  if (!exceededLabels || exceededLabels.length === 0) return "";
  return `⚠️ Sudah melebihi batas harian ${exceededLabels.join(", ")} hari ini — coba dikurangi dulu ya.`;
}

// Fixed, deterministic line for the morning slot's weekly weigh-in check
// (app/api/cron/reminders/route.js decides WHETHER to pass this — no
// weight_logs entry in the last 7 days) — a static check like this doesn't
// need a Gemini call the way the affirmation/fact `nudge` does.
export const WEIGHT_NUDGE_TEXT = "📏 Belum catat berat badan 7 hari terakhir — yuk timbang & catat di Dashboard.";

// Morning slot (07:00 WIB, unconditional): greeting + affirmation-or-fact
// (the `nudge` — see generateDailyNudge in lib/gemini.js, same function
// reused for morning/dinner/night), plus an optional weekly weight-nudge
// clause (space-appended, same pattern as buildReminderBody's limitWarning).
//
// `careerClause` (optional): buildCareerClause's output — appended last.
export function buildMorningBody({ name, nudge, weightNudge, careerClause }) {
  const base = `${greet(name, "Pagi")} ${nudge}`.trim();
  return [base, weightNudge, careerClause].filter(Boolean).join(" ");
}

// Morning-slot line for members whose daily Career radar search (06:30 WIB,
// app/api/cron/career/route.js) found new items today. "" when none.
export function buildCareerClause(newCount) {
  if (!newCount || newCount <= 0) return "";
  return `💼 ${newCount} peluang baru di Career radar hari ini.`;
}

// Lunch slot (12:00 WIB, unconditional — always sent regardless of whether a
// meal's already logged, per the answered question): nudge to log lunch +
// a nutrition-specific fact (`mealFact` — see generateMealFact, distinct
// from the general affirmation/fact nudge).
export function buildLunchBody({ name, mealFact }) {
  return `${greet(name, "Siang")} Waktunya makan siang — jangan lupa dicatat di Bloom ya. ${mealFact}`.trim();
}

// Night slot (21:30 WIB, unconditional): sleep reminder + affirmation
// (reuses the same `nudge` function as morning/dinner).
export function buildNightBody({ name, nudge }) {
  return `${greet(name, "Malam")} Waktunya istirahat, jangan begadang ya. ${nudge}`.trim();
}

// Static fallback bank — used when Gemini is unavailable (missing key,
// rate-limited, network error) so the daily reminder still says *something*
// warm instead of just the bare "belum catat..." line every single day.
// Deliberately generic (not trimester/week-specific) since the fallback path
// often runs precisely when we can't afford a slow/failing external call —
// trimester-specific facts are Gemini's job (lib/gemini.js:generateDailyNudge),
// this is just the safety net under it.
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

// Same string-hash approach as pickFallbackNudge below, factored out so both
// pickers rotate through their own bank the same deterministic way.
function pickFromBank(bank, seed) {
  let hash = 0;
  const s = String(seed || "");
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return bank[Math.abs(hash) % bank.length];
}

// Deterministic pick from a string seed (e.g. `${userId}:${dateIso}`) — same
// seed always picks the same line, so a retried cron run or a user with two
// subscribed devices doesn't get two different-feeling messages for the same
// day. Rotates through the whole bank across seeds via a simple string hash;
// not cryptographic, just needs to spread reasonably evenly.
//
// `mode` picks the bank: prenatal (the original FALLBACK_NUDGES, default),
// lactation, or regular (dad / kid / post-pregnancy mom).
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

// Lunch-specific fallback bank — used when generateMealFact (lib/gemini.js)
// is unavailable. Deliberately about nutrition needs during pregnancy
// specifically (not general pregnancy facts, that's FALLBACK_NUDGES's job),
// matching what the lunch slot is meant to nudge: eating well, not just
// eating.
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

// Sums each user's { sent, pruned, skipped, emailed } result (one per
// settled task in app/api/cron/reminders/route.js's Promise.all over
// userIds) into the route's final response totals. Pulled out as its own
// pure function -- like everything else in this file -- so the one bit of
// the route's own logic that *can* be unit-tested without mocking
// Gemini/Supabase/web-push/Resend actually is, instead of only being
// exercised by production traffic. `emailed` counts the email fallback
// (lib/emailSender.js) sent when every one of a user's push subscriptions
// failed this run -- see the route's own comment for exactly when that fires.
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
