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

// How far back the morning slot's "belum timbang" check looks -- 7 days
// inclusive of today (addDays(today, -6) through today), so a user who
// weighs in roughly weekly never gets nudged, regardless of which day of
// the week they happen to log on.
const WEIGHT_NUDGE_WINDOW_DAYS = 6;

// Same 7-day-inclusive-of-today window, for the lunch slot's shared fun
// fact: a bucket's own meal_fact_history isn't allowed to repeat within
// this many days back (see lib/gemini.js's generateMealFact avoid-list and
// the baseline migration's meal_fact_history).
const MEAL_FACT_HISTORY_WINDOW_DAYS = 6;

// The one scheduled sender behind all 4 daily slots (see vercel.json):
//   07:00 WIB morning (unconditional), 12:00 WIB lunch (unconditional),
//   19:00 WIB dinner (only if meal and/or vitamin isn't logged yet today,
//     a daily limit is exceeded, or -- mom, prenatal, week 28+ -- no kick
//     counter session yet today),
//   21:30 WIB night (unconditional).
// One shared route dispatched by `?kind=` instead of 4 near-duplicate files
// -- only "what content does this slot send" differs; fetching
// subscriptions/profiles and the send+prune loop are identical across kinds.
export const runtime = "nodejs";
export const maxDuration = 60;

const KINDS = new Set(["morning", "lunch", "dinner", "night"]);
const TITLES = { morning: "☀️ Bloom", lunch: "🍽️ Bloom", dinner: "💊 Bloom", night: "🌙 Bloom" };
const TZ = "Asia/Jakarta";

// Distinct user_ids from an array of rows -- Supabase JS has no
// "select distinct", and at this app's personal/family scale, deduping the
// returned rows in JS is simpler than a raw SQL RPC for the same result.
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
    // Vercel Runtime Logs don't capture response bodies, only console
    // output -- without this, a "no subscriptions at all" run (e.g. every
    // subscription got pruned as dead, see the isDead branch below) looks
    // identical to a healthy send in the dashboard: just a 200.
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
  // Family modes: each member's nutrition mode decides the reminder content
  // (prenatal = exactly the original texts; breastfeeding / regular get
  // their own nudges + facts). Dad and kid are always regular.
  const modeForUser = (userId) => effectiveMode(roleByUser.get(userId) || null, profileByUser.get(userId)?.nutrition_mode);
  const isChildUser = (userId) => {
    const age = ageInYears(profileByUser.get(userId)?.birth_date || null, today);
    return age != null ? age < 18 : roleByUser.get(userId) === "kid";
  };

  // Per-user nutrient goal overrides (see lib/nutrition.js's
  // resolveEffectiveGoals) -- only the dinner slot's exceeded-limit check
  // needs these today, but fetched here alongside profileByUser (not
  // gated by kind) since it's one cheap admin-client query either way and
  // keeps this grouping next to the profile data it pairs with.
  const { data: goalRowsAll } = await supabase.from("nutrient_goals").select("*").in("user_id", userIds);
  const goalsByUser = new Map();
  (goalRowsAll || []).forEach((g) => {
    if (!goalsByUser.has(g.user_id)) goalsByUser.set(g.user_id, []);
    goalsByUser.get(g.user_id).push(g);
  });

  // Only the dinner slot needs to know who's already logged today -- the
  // other 3 slots are unconditional, so skip these queries entirely for them
  // (no point paying for a scan the content doesn't use).
  let mealUserIds = new Set();
  let vitaminUserIds = new Set();
  // Per-user sugar/sodium/etc. totals for today, `{ [userId]: { [limitKey]: number } }`
  // -- lets the dinner slot warn independently of the missing-meal/vitamin
  // check below (a user who logged everything can still be over a limit).
  let limitTotalsByUser = {};
  // Who has a vitamin catalog at all -- a member who never added a vitamin
  // (most dads/kids) shouldn't be told "belum minum vitamin" every night.
  let usersWithVitamins = new Set();
  // Who already started a kick counter session today (mom, prenatal mode)
  // -- the dinner push reminds the rest from week 28 (lib/kicks.js).
  let kickedUserIds = new Set();
  if (kind === "dinner") {
    const [{ data: vitaminOwners }, { data: kickRows }] = await Promise.all([
      supabase.from("vitamins").select("user_id").in("user_id", userIds),
      supabase.from("kick_sessions").select("user_id").eq("date", today).in("user_id", userIds),
    ]);
    usersWithVitamins = distinctUserIds(vitaminOwners);
    kickedUserIds = distinctUserIds(kickRows);
    // ALL_TRACKED_NUTRIENTS, not just the fixed 5 LIMIT_ORDER columns --
    // which of these count as a "limit" is per-user now (resolveEffectiveGoals),
    // so every tracked column needs summing; exceededGoalLabels below decides
    // which ones actually matter for each user.
    const cols = ALL_TRACKED_NUTRIENTS.join(",");
    const [{ data: mealRows }, { data: vitaminCheckRows }] = await Promise.all([
      supabase.from("meals").select(`user_id, ${cols}`).eq("date", today).in("user_id", userIds),
      supabase.from("vitamin_checks").select("user_id, vitamin_id").eq("date", today).eq("checked", true).in("user_id", userIds),
    ]);
    mealUserIds = distinctUserIds(mealRows);
    vitaminUserIds = distinctUserIds(vitaminCheckRows);

    // vitamin_checks only names which vitamin_id was checked -- need each of
    // those vitamins' own tracked columns to actually sum anything.
    const checkedVitaminIds = [...new Set((vitaminCheckRows || []).map((c) => c.vitamin_id))];
    let vitaminRows = [];
    if (checkedVitaminIds.length > 0) {
      const { data } = await supabase.from("vitamins").select(`id, ${cols}`).in("id", checkedVitaminIds);
      vitaminRows = data || [];
    }
    const vitaminById = new Map(vitaminRows.map((v) => [v.id, v]));
    // Re-attach each check row's own user_id to its vitamin's tracked columns
    // (one vitamins row, looked up per check, since the same catalog vitamin
    // could in principle be checked by more than one check row).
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

  // Only the morning slot carries the weekly "belum timbang" nudge -- same
  // "only query what a slot's content needs" discipline as the dinner-only
  // block above, so the other 3 slots pay nothing extra.
  let weighedUserIds = new Set();
  // Morning also announces new Career radar items the 06:30 WIB search
  // (app/api/cron/career/route.js) found today -- for members who use it.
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

  // Only the lunch slot's fun fact is shared: ONE Gemini call per distinct
  // trimester bucket present among today's subscribers ("t1"/"t2"/"t3"/
  // "unknown" for no profiles.hpht set), not once per user -- see
  // lib/gemini.js's generateMealFact and the baseline migration's
  // meal_fact_history. bucketKeyForUser mirrors the same
  // computeGestationalAge -> trimesterForWeeks pipeline the per-user loop
  // below still uses for morning/dinner/night's own (untouched, per-user)
  // nudge -- computed twice rather than threaded through as a precomputed
  // map, since both are cheap/pure/no-I/O and this keeps that loop's
  // existing per-kind logic otherwise unchanged.
  //
  // Non-prenatal members get their own buckets ("lactation" / "regular") --
  // a dad shouldn't get a pregnancy fact.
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
      // Schema not applied yet (see the improver plan's manual-deploy note)
      // -> this errors, `recentRows` stays undefined, avoidFacts degrades to
      // [] below -- best-effort, never blocks the send, same philosophy as
      // the dinner slot's limit-totals reads above.
      const { data: recentRows } = trimester
        ? await historyQuery.eq("trimester", trimester)
        : await historyQuery.is("trimester", null);
      const avoidFacts = (recentRows || []).map((r) => r.fact);

      let fact;
      try {
        fact = await generateMealFact({ trimester, avoidFacts, mode });
        // Best-effort dedup only (per the approved plan): Gemini ignoring
        // the avoid-list isn't retried, just logged for visibility.
        if (avoidFacts.includes(fact)) {
          console.warn(`cron/reminders lunch fun fact repeated recent history for bucket=${bucketKey}: "${fact}"`);
        }
        await supabase.from("meal_fact_history").insert({ kind: "lunch", trimester, fact, mode });
      } catch {
        // Per-bucket, per-run seed (not per-user) -- an outage still shows
        // the same fallback line to everyone sharing this bucket today.
        // Not written to meal_fact_history: it's static-bank text Gemini
        // never actually said, and would pollute future avoid-lists.
        fact = pickMealFactFallback(`${today}:${bucketKey}`, mode);
      }
      mealFactByBucket.set(bucketKey, fact);
    }));
  }

  // Every user is independent (own Gemini call, own subscriptions to push
  // to), so they're processed concurrently rather than summed one-by-one --
  // total wall-clock becomes roughly "slowest single user" instead of "every
  // user's time added together", which is what let this route blow past
  // Vercel's 60s function timeout as the subscriber count grew. Each task
  // returns its own { sent, pruned, skipped } instead of mutating a shared
  // counter, and sumReminderResults (lib/reminderLogic.js) adds them up once
  // every task has settled.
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
      // trimester can be null (no profiles.hpht set) -- same "t1" fallback
      // convention as lib/pregnancy.js's trimesterForDate uses everywhere else.
      // Non-prenatal members fall back to their AKG 2019 defaults instead.
      const goalCtx = mode === "prenatal"
        ? trimester || "t1"
        : nutritionContextFor({ ...(profile || {}), nutrition_mode: mode }, role, today);
      const userEffectiveGoals = resolveEffectiveGoals(goalsByUser.get(userId) || [], goalCtx);
      const exceededLabels = exceededGoalLabels(limitTotalsByUser[userId] || {}, userEffectiveGoals);
      // Both already logged AND no daily limit exceeded -- nothing to nudge
      // about. A user who logged everything but went over a limit still
      // gets a heads-up (the `exceededLabels.length === 0` clause is new).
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
    } else { // lunch -- shared per trimester bucket, see mealFactByBucket above
      body = buildLunchBody({ name, mealFact: mealFactByBucket.get(bucketKeyForUser(userId)) });
    }

    const payload = { title: TITLES[kind], body, url: "/dashboard" };
    // Same reasoning one level down: this user's own devices/subscriptions
    // are independent sends, so they go out concurrently too instead of
    // one-by-one.
    const subResults = await Promise.all(subscriptionsByUser.get(userId).map(async (row) => {
      const result = await sendPush(row, payload);
      if (result.ok) return { sent: 1, pruned: 0 };
      if (result.isDead) {
        await supabase.from("push_subscriptions").delete().eq("id", row.id);
        return { sent: 0, pruned: 1 };
      }
      // A non-dead failure (network hiccup, push service outage, ...) is
      // logged by sendPush itself and just moved past -- no same-run retry.
      return { sent: 0, pruned: 0 };
    }));

    const sentCount = subResults.reduce((n, r) => n + r.sent, 0);
    const prunedCount = subResults.reduce((n, r) => n + r.pruned, 0);

    // Last-resort fallback: every subscription this user had failed this
    // run (whether just pruned as dead above, or a transient failure
    // sendPush already logged) -- try email instead of leaving them with
    // nothing. subscriptionsByUser.get(userId) is never empty here (userIds
    // only contains users who had >=1 subscription row to begin with), so
    // this only fires on a genuine "push attempted, none of it landed" --
    // never for the dinner slot's early-return skip above, which never
    // reaches this point at all.
    let emailedCount = 0;
    if (sentCount === 0) {
      const { data: authUser } = await supabase.auth.admin.getUserById(userId);
      const email = authUser?.user?.email;
      if (email && await sendReminderEmail(email, TITLES[kind], body)) emailedCount = 1;
    }

    return { sent: sentCount, pruned: prunedCount, skipped: 0, emailed: emailedCount };
  }));

  const { sent, pruned, skipped, emailed } = sumReminderResults(userResults);

  // Same reasoning as the early-return above -- this is the only place the
  // real per-run outcome (did anything actually get pushed, or did every
  // subscription silently fail/get pruned, and did the email fallback catch
  // it) is visible anywhere, since it otherwise only exists in the response
  // body Vercel Logs doesn't show.
  console.log(`cron/reminders kind=${kind} sent=${sent} pruned=${pruned} skipped=${skipped} emailed=${emailed} subscribers=${userIds.length}`);
  return NextResponse.json({ kind, sent, pruned, skipped, emailed, subscribers: userIds.length });
}
