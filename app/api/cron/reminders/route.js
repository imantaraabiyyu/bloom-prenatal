import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { sendPush } from "@/lib/pushSender";
import { sendReminderEmail } from "@/lib/emailSender";
import { generateDailyNudge, generateMealFact } from "@/lib/gemini";
import {
  pickMissing, buildReminderBody, buildMorningBody, buildLunchBody, buildNightBody,
  pickFallbackNudge, pickMealFactFallback, sumReminderResults, buildLimitWarningClause,
  WEIGHT_NUDGE_TEXT, buildCareerClause,
} from "@/lib/reminderLogic";
import { needsKickReminder } from "@/lib/kicks";
import { effectiveMode, resolveMenu } from "@/lib/family";
import { nutritionContextFor, ageInYears } from "@/lib/akg";
import { todayISOInTimeZone, ALL_TRACKED_NUTRIENTS, groupLimitTotalsByUser, mergeUserTotals, exceededGoalLabels, resolveEffectiveGoals } from "@/lib/nutrition";
import { computeGestationalAge, trimesterForWeeks, addDays } from "@/lib/pregnancy";

// 7 days inclusive of today, so weekly weighers never get nudged
const WEIGHT_NUDGE_WINDOW_DAYS = 6;

// Lunch fun facts may not repeat within this window (meal_fact_history)
const MEAL_FACT_HISTORY_WINDOW_DAYS = 6;

// One sender for all 4 daily WIB slots (vercel.json), selected by ?kind=
export const runtime = "nodejs";
export const maxDuration = 60;

const KINDS = new Set(["morning", "lunch", "dinner", "night"]);
const TITLES = { morning: "☀️ Bloom", lunch: "🍽️ Bloom", dinner: "💊 Bloom", night: "🌙 Bloom" };
const TZ = "Asia/Jakarta";

// Supabase JS has no select distinct; dedupe in JS
function distinctUserIds(rows) {
  return new Set((rows || []).map((r) => r.user_id));
}

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const kind = new URL(request.url).searchParams.get("kind");
  if (!KINDS.has(kind)) {
    return NextResponse.json({ error: `kind wajib salah satu dari: ${[...KINDS].join(", ")}` }, { status: 400 });
  }

  const supabase = getSupabaseAdminClient();
  const today = todayISOInTimeZone(TZ);

  const { data: subscriptionRows, error: subError } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth_key");
  if (subError) return NextResponse.json({ error: subError.message }, { status: 500 });
  if (!subscriptionRows || subscriptionRows.length === 0) {
    // Vercel logs don't show response bodies, so log the outcome
    console.log(`cron/reminders kind=${kind} sent=0 pruned=0 skipped=0 emailed=0 subscribers=0`);
    return NextResponse.json({ kind, sent: 0, pruned: 0, skipped: 0, emailed: 0, subscribers: 0 });
  }

  const userIds = [...distinctUserIds(subscriptionRows)];
  const subscriptionsByUser = new Map();
  subscriptionRows.forEach((row) => {
    if (!subscriptionsByUser.has(row.user_id)) subscriptionsByUser.set(row.user_id, []);
    subscriptionsByUser.get(row.user_id).push(row);
  });

  const [{ data: profileRows }, { data: membershipRows }] = await Promise.all([
    supabase.from("profiles")
      .select("user_id, hpht, name, nutrition_mode, birth_date, sex, lactation_start, menu_prefs")
      .in("user_id", userIds),
    supabase.from("family_members").select("user_id, role").in("user_id", userIds),
  ]);
  const profileByUser = new Map((profileRows || []).map((p) => [p.user_id, p]));
  const roleByUser = new Map((membershipRows || []).map((m) => [m.user_id, m.role]));
  // Nutrition mode picks the reminder content; dad and kid are always regular
  const modeForUser = (userId) => effectiveMode(roleByUser.get(userId) || null, profileByUser.get(userId)?.nutrition_mode);
  const isChildUser = (userId) => {
    const age = ageInYears(profileByUser.get(userId)?.birth_date || null, today);
    return age != null ? age < 18 : roleByUser.get(userId) === "kid";
  };

  const { data: goalRowsAll } = await supabase.from("nutrient_goals").select("*").in("user_id", userIds);
  const goalsByUser = new Map();
  (goalRowsAll || []).forEach((g) => {
    if (!goalsByUser.has(g.user_id)) goalsByUser.set(g.user_id, []);
    goalsByUser.get(g.user_id).push(g);
  });

  // Only the dinner slot is conditional, so only it queries today's logs
  let mealUserIds = new Set();
  let vitaminUserIds = new Set();
  // { [userId]: { [nutrient]: number } }; over-limit warns even if everything is logged
  let limitTotalsByUser = {};
  // Members with no vitamins shouldn't get "belum minum vitamin"
  let usersWithVitamins = new Set();
  // Dinner reminds prenatal moms from week 28 with no kick session today
  let kickedUserIds = new Set();
  if (kind === "dinner") {
    const [{ data: vitaminOwners }, { data: kickRows }] = await Promise.all([
      supabase.from("vitamins").select("user_id").in("user_id", userIds),
      supabase.from("kick_sessions").select("user_id").eq("date", today).in("user_id", userIds),
    ]);
    usersWithVitamins = distinctUserIds(vitaminOwners);
    kickedUserIds = distinctUserIds(kickRows);
    // Sum every tracked column: which ones count as limits is per-user
    const cols = ALL_TRACKED_NUTRIENTS.join(",");
    const [{ data: mealRows }, { data: vitaminCheckRows }] = await Promise.all([
      supabase.from("meals").select(`user_id, ${cols}`).eq("date", today).in("user_id", userIds),
      supabase.from("vitamin_checks").select("user_id, vitamin_id").eq("date", today).eq("checked", true).in("user_id", userIds),
    ]);
    mealUserIds = distinctUserIds(mealRows);
    vitaminUserIds = distinctUserIds(vitaminCheckRows);

    const checkedVitaminIds = [...new Set((vitaminCheckRows || []).map((c) => c.vitamin_id))];
    let vitaminRows = [];
    if (checkedVitaminIds.length > 0) {
      const { data } = await supabase.from("vitamins").select(`id, ${cols}`).in("id", checkedVitaminIds);
      vitaminRows = data || [];
    }
    const vitaminById = new Map(vitaminRows.map((v) => [v.id, v]));
    const vitaminRowsWithUser = (vitaminCheckRows || [])
      .map((c) => {
        const v = vitaminById.get(c.vitamin_id);
        return v ? { ...v, user_id: c.user_id } : null;
      })
      .filter(Boolean);

    limitTotalsByUser = mergeUserTotals(
      groupLimitTotalsByUser(mealRows || [], ALL_TRACKED_NUTRIENTS),
      groupLimitTotalsByUser(vitaminRowsWithUser, ALL_TRACKED_NUTRIENTS),
      ALL_TRACKED_NUTRIENTS
    );
  }

  let weighedUserIds = new Set();
  // New items from the 06:30 WIB Career radar search (app/api/cron/career)
  const newCareerByUser = new Map();
  if (kind === "morning") {
    const { data: careerRows } = await supabase
      .from("career_opportunities").select("user_id")
      .eq("found", today).eq("status", "new").eq("source", "cron").in("user_id", userIds);
    (careerRows || []).forEach((r) => newCareerByUser.set(r.user_id, (newCareerByUser.get(r.user_id) || 0) + 1));
    const { data: weightRows } = await supabase
      .from("weight_logs")
      .select("user_id")
      .gte("date", addDays(today, -WEIGHT_NUDGE_WINDOW_DAYS))
      .in("user_id", userIds);
    weighedUserIds = distinctUserIds(weightRows);
  }

  // One shared Gemini fact per trimester/mode bucket, not per user
  function bucketKeyForUser(userId) {
    const mode = modeForUser(userId);
    if (mode !== "prenatal") return mode;
    const profile = profileByUser.get(userId);
    const ga = profile?.hpht ? computeGestationalAge(profile.hpht, today) : null;
    const trimester = ga ? trimesterForWeeks(ga.weeks) : null;
    return trimester || "unknown";
  }

  const mealFactByBucket = new Map();
  if (kind === "lunch") {
    const distinctBuckets = [...new Set(userIds.map(bucketKeyForUser))];
    await Promise.all(distinctBuckets.map(async (bucketKey) => {
      const mode = bucketKey === "lactation" || bucketKey === "regular" ? bucketKey : "prenatal";
      const trimester = mode !== "prenatal" || bucketKey === "unknown" ? null : bucketKey;
      const historyQuery = supabase
        .from("meal_fact_history")
        .select("fact")
        .eq("kind", "lunch")
        .eq("mode", mode)
        .gte("created_at", addDays(today, -MEAL_FACT_HISTORY_WINDOW_DAYS));
      // A query error just means no avoid-list; never blocks the send
      const { data: recentRows } = trimester
        ? await historyQuery.eq("trimester", trimester)
        : await historyQuery.is("trimester", null);
      const avoidFacts = (recentRows || []).map((r) => r.fact);

      let fact;
      try {
        fact = await generateMealFact({ trimester, avoidFacts, mode });
        // Best-effort dedup: a repeat is logged, not retried
        if (avoidFacts.includes(fact)) {
          console.warn(`cron/reminders lunch fun fact repeated recent history for bucket=${bucketKey}: "${fact}"`);
        }
        await supabase.from("meal_fact_history").insert({ kind: "lunch", trimester, fact, mode });
      } catch {
        // Fallback text isn't saved to history so it never pollutes the avoid-list
        fact = pickMealFactFallback(`${today}:${bucketKey}`, mode);
      }
      mealFactByBucket.set(bucketKey, fact);
    }));
  }

  // Users run concurrently to stay under Vercel's 60s function limit
  const userResults = await Promise.all(userIds.map(async (userId) => {
    const profile = profileByUser.get(userId);
    const name = profile?.name || null;
    const mode = modeForUser(userId);
    const role = roleByUser.get(userId) || null;
    const ga = mode === "prenatal" && profile?.hpht ? computeGestationalAge(profile.hpht, today) : null;
    const trimester = ga ? trimesterForWeeks(ga.weeks) : null;
    const weeks = ga ? ga.weeks : null;
    const nudgeArgs = { trimester, weeks, mode, isChild: isChildUser(userId) };

    let body;
    if (kind === "dinner") {
      const missing = pickMissing(mealUserIds, vitaminUserIds, userId);
      const missingMeal = missing.missingMeal;
      const missingVitamin = missing.missingVitamin && usersWithVitamins.has(userId);
      // No HPHT falls back to t1 like trimesterForDate; other modes use AKG 2019 defaults
      const goalCtx = mode === "prenatal"
        ? trimester || "t1"
        : nutritionContextFor({ ...(profile || {}), nutrition_mode: mode }, role, today);
      const userEffectiveGoals = resolveEffectiveGoals(goalsByUser.get(userId) || [], goalCtx);
      const exceededLabels = exceededGoalLabels(limitTotalsByUser[userId] || {}, userEffectiveGoals);
      const missingKick = needsKickReminder({ mode, weeks, countedToday: kickedUserIds.has(userId) });
      if (!missingMeal && !missingVitamin && !missingKick && exceededLabels.length === 0) return { sent: 0, pruned: 0, skipped: 1 };
      let nudge;
      try { nudge = await generateDailyNudge(nudgeArgs); }
      catch { nudge = pickFallbackNudge(`${userId}:${today}:dinner`, mode); }
      body = buildReminderBody({ missingMeal, missingVitamin, missingKick, nudge, name, limitWarning: buildLimitWarningClause(exceededLabels) });
    } else if (kind === "morning" || kind === "night") {
      let nudge;
      try { nudge = await generateDailyNudge(nudgeArgs); }
      catch { nudge = pickFallbackNudge(`${userId}:${today}:${kind}`, mode); }
      const careerEnabled = !!role && resolveMenu(role, profile?.menu_prefs).some((m) => m.key === "career");
      body = kind === "morning"
        ? buildMorningBody({
          name, nudge,
          weightNudge: weighedUserIds.has(userId) ? "" : WEIGHT_NUDGE_TEXT,
          careerClause: careerEnabled ? buildCareerClause(newCareerByUser.get(userId) || 0) : "",
        })
        : buildNightBody({ name, nudge });
    } else { // lunch: shared per bucket (mealFactByBucket)
      body = buildLunchBody({ name, mealFact: mealFactByBucket.get(bucketKeyForUser(userId)) });
    }

    const payload = { title: TITLES[kind], body, url: "/dashboard" };
    const subResults = await Promise.all(subscriptionsByUser.get(userId).map(async (row) => {
      const result = await sendPush(row, payload);
      if (result.ok) return { sent: 1, pruned: 0 };
      if (result.isDead) {
        await supabase.from("push_subscriptions").delete().eq("id", row.id);
        return { sent: 0, pruned: 1 };
      }
      // Non-dead failures are already logged by sendPush; no same-run retry
      return { sent: 0, pruned: 0 };
    }));

    const sentCount = subResults.reduce((n, r) => n + r.sent, 0);
    const prunedCount = subResults.reduce((n, r) => n + r.pruned, 0);

    // Email fallback only when every push for this user failed
    let emailedCount = 0;
    if (sentCount === 0) {
      const { data: authUser } = await supabase.auth.admin.getUserById(userId);
      const email = authUser?.user?.email;
      if (email && await sendReminderEmail(email, TITLES[kind], body)) emailedCount = 1;
    }

    return { sent: sentCount, pruned: prunedCount, skipped: 0, emailed: emailedCount };
  }));

  const { sent, pruned, skipped, emailed } = sumReminderResults(userResults);

  // The only place the real run outcome is visible in Vercel logs
  console.log(`cron/reminders kind=${kind} sent=${sent} pruned=${pruned} skipped=${skipped} emailed=${emailed} subscribers=${userIds.length}`);
  return NextResponse.json({ kind, sent, pruned, skipped, emailed, subscribers: userIds.length });
}
