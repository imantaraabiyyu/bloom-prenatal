import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabaseServer";
import { streamTranscribeVoiceNote, isGeminiBusyError, GEMINI_BUSY_MESSAGE } from "@/lib/gemini";

// Authenticated Gemini proxy for journal voice notes; streams NDJSON progress/done/error
export const runtime = "nodejs";
export const maxDuration = 60;

// ~11MB decoded; generous ceiling above a 10-minute voice note (MAX_RECORDING_SECONDS)
const MAX_AUDIO_BASE64_LENGTH = 15_000_000;

export async function POST(request) {
  const supabase = getSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Kamu perlu login dulu." }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body request tidak valid." }, { status: 400 });
  }

  const audio = body?.audio;
  // Only affects prompt wording, so trusting the client value is fine
  const mode = ["prenatal", "lactation", "regular"].includes(body?.mode) ? body.mode : "prenatal";
  if (!audio?.base64 || !audio?.mimeType) {
    return NextResponse.json({ error: "Lampirkan audio voice note dulu." }, { status: 400 });
  }
  if (audio.base64.length > MAX_AUDIO_BASE64_LENGTH) {
    return NextResponse.json({ error: "Rekamannya terlalu besar untuk ditranskrip." }, { status: 413 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      try {
        const result = await streamTranscribeVoiceNote({ base64: audio.base64, mimeType: audio.mimeType, mode }, (progress) => {
          send({ type: "progress", ...progress });
        });
        send({ type: "done", result });
      } catch (e) {
        console.error("journal transcribe stream error:", e);
        send({
          type: "error",
          error: isGeminiBusyError(e) ? GEMINI_BUSY_MESSAGE : "Gagal mentranskrip voice note ini. Coba lagi sebentar lagi.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
