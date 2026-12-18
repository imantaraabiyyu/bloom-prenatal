import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabaseServer";
import { generateCoverLetter, isGeminiBusyError, GEMINI_BUSY_MESSAGE } from "@/lib/gemini";
import { ageInYears } from "@/lib/akg";
import { todayISOInTimeZone } from "@/lib/nutrition";

// Drafts a cover letter for one of the caller's own Career radar items and
// saves it on that item. Everything goes through the caller's own
// cookie-session Supabase client, so RLS guarantees they can only read and
// update their own career_opportunities row — no service-role access here.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request) {
  const supabase = getSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Sesi kamu sudah habis, silakan login ulang." }, { status: 401 });
  }

  let body;
  try { body = await request.json(); } catch { body = null; }
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Item tidak valid." }, { status: 400 });
  }

  const [{ data: item }, { data: profile }, { data: membership }] = await Promise.all([
    supabase.from("career_opportunities").select("id, title, org, location, fit, url").eq("id", id).maybeSingle(),
    supabase.from("profiles").select("name, birth_date, career_prefs").eq("user_id", user.id).maybeSingle(),
    supabase.from("family_members").select("role").eq("user_id", user.id).maybeSingle(),
  ]);
  if (!item) return NextResponse.json({ error: "Item tidak ditemukan." }, { status: 404 });

  const age = ageInYears(profile?.birth_date || null, todayISOInTimeZone("Asia/Jakarta"));
  const isKid = age != null ? age < 18 : membership?.role === "kid";

  let letter;
  try {
    letter = await generateCoverLetter({ item, prefs: profile?.career_prefs || {}, name: profile?.name || "", isKid });
  } catch (e) {
    console.error("career/letter gemini error:", e);
    const msg = isGeminiBusyError(e) ? GEMINI_BUSY_MESSAGE : "Gagal membuat draf surat. Coba lagi sebentar lagi.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const { error: saveError } = await supabase
    .from("career_opportunities")
    .update({ letter, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (saveError) console.error("career/letter save error:", saveError);

  return NextResponse.json({ letter });
}
