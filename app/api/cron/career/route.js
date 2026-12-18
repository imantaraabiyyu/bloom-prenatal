import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { searchCareerOpportunities } from "@/lib/gemini";
import { todayISOInTimeZone } from "@/lib/nutrition";
import { ageInYears } from "@/lib/akg";
import { resolveMenu } from "@/lib/family";
import {
  buildCareerSearchPrompt, parseLenientJson, sanitizeCareerItems, selectCareerSearchMembers, withDeadline,
} from "@/lib/career";

// Daily Career radar search (vercel.json: 23:30 UTC = 06:30 WIB, before the 07:00 morning push that announces new items). For every
// member who has Career radar in their menu and a search focus in Profil,
// asks Gemini (with Google Search grounding) for open opportunities that fit
// THEIR preferences, sanitizes the answer (https-only official links, known
// kinds, no closed deadlines), and adds the new ones to their private list
// — deduped against everything they already have, including items they
// dismissed. Never applies to anything on anyone's behalf.
//
// Uses the service-role client (lib/supabaseAdmin.js) because it writes
// across members, like app/api/cron/reminders/route.js. Members run in
// parallel; one member's failure or timeout is logged in career_runs and
// doesn't affect the others. Re-running the same day skips members already
// searched unless `?force=1`.
export const runtime = "nodejs";
export const maxDuration = 60;

const TZ = "Asia/Jakarta";
const PER_MEMBER_DEADLINE_MS = 50000;
const MAX_ITEMS_PER_RUN = 8;

async function searchForMember(supabase, member, today) {
  const { data: existingRows } = await supabase
    .from("career_opportunities").select("title").eq("user_id", member.user_id)
    .order("created_at", { ascending: false }).limit(40);
  const prompt = buildCareerSearchPrompt({
    prefs: member.career_prefs || {},
    role: member.role,
    ageYears: ageInYears(member.birth_date || null, today),
    todayIso: today,
    existing: (existingRows || []).map((r) => r.title),
  });
  const text = await searchCareerOpportunities(prompt);
  const items = sanitizeCareerItems(parseLenientJson(text), { todayIso: today, max: MAX_ITEMS_PER_RUN });
  if (items.length === 0) return 0;
  const rows = items.map((i) => ({ ...i, user_id: member.user_id, found: today, status: "new", source: "cron" }));
  const { data: inserted, error } = await supabase
    .from("career_opportunities")
    .upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true })
    .select("id");
  if (error) throw error;
  return (inserted || []).length;
}

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const force = new URL(request.url).searchParams.get("force") === "1";
  const supabase = getSupabaseAdminClient();
  const today = todayISOInTimeZone(TZ);

  const [{ data: profiles, error: pErr }, { data: memberships, error: mErr }, { data: runs }] = await Promise.all([
    supabase.from("profiles").select("user_id, birth_date, menu_prefs, career_prefs"),
    supabase.from("family_members").select("user_id, role"),
    supabase.from("career_runs").select("user_id").eq("run_date", today),
  ]);
  if (pErr || mErr) return NextResponse.json({ error: (pErr || mErr).message }, { status: 500 });

  const members = selectCareerSearchMembers({
    profiles, memberships, ranToday: new Set((runs || []).map((r) => r.user_id)), force, resolveMenu,
  });

  const results = await Promise.allSettled(members.map((m) =>
    withDeadline(searchForMember(supabase, m, today), PER_MEMBER_DEADLINE_MS, "career search")));

  const runRows = results.map((r, i) => ({
    user_id: members[i].user_id,
    run_date: today,
    added: r.status === "fulfilled" ? r.value : 0,
    error: r.status === "rejected" ? String(r.reason?.message || r.reason).slice(0, 300) : null,
  }));
  if (runRows.length) {
    const { error } = await supabase.from("career_runs").insert(runRows);
    if (error) console.error("cron/career career_runs insert error:", error.message);
  }
  runRows.filter((r) => r.error).forEach((r) => console.error(`cron/career user=${r.user_id} error: ${r.error}`));

  const summary = {
    date: today,
    members: members.length,
    added: runRows.reduce((n, r) => n + r.added, 0),
    failed: runRows.filter((r) => r.error).length,
  };
  console.log(`cron/career date=${summary.date} members=${summary.members} added=${summary.added} failed=${summary.failed}`);
  return NextResponse.json(summary);
}
