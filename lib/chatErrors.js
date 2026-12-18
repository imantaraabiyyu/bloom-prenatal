// Client-safe: no server-only imports, so the chat page can use it.

// `code` values app/api/nutrition-chat/route.js sends on errors and stream "error" events.
export const CHAT_ERROR_MESSAGES = {
  auth: "Sesi kamu sudah habis, silakan login ulang lalu kirim lagi pesannya.",
  network: "Koneksi internet terputus. Cek jaringanmu lalu kirim ulang ya.",
  busy: "Gemini API lagi dibatasi kuotanya, belum bisa diproses sekarang. Coba lagi beberapa saat lagi ya.",
  too_large: "Fotonya terlalu besar. Coba foto lain atau perkecil dulu.",
  invalid: "Pesannya belum bisa diproses. Tulis sesuatu atau lampirkan foto dulu.",
  generic: "Ada gangguan pas memproses pesannya. Coba kirim ulang sebentar lagi.",
};

// Server text is kept only for invalid/too_large/generic; auth/network/busy wording is fixed.
export function classifyChatError({ status, code, serverMessage, networkFailure } = {}) {
  let kind = "generic";
  if (networkFailure) kind = "network";
  else if (code && CHAT_ERROR_MESSAGES[code]) kind = code;
  else if (status === 401 || status === 403) kind = "auth";
  else if (status === 413) kind = "too_large";
  else if (status === 400) kind = "invalid";
  else if (status === 429 || status === 503) kind = "busy";

  const useServerText = ["invalid", "too_large", "generic"].includes(kind) && serverMessage;
  return {
    kind,
    message: useServerText ? serverMessage : CHAT_ERROR_MESSAGES[kind],
    needsLogin: kind === "auth",
  };
}

// Empty for a streaming placeholder or an error notice.
export function buildBubbleCopyText({ text, analysisText, verdictLabel, verdictReason, streaming, isError } = {}) {
  if (streaming || isError) return "";
  const verdict = verdictLabel ? `${verdictLabel}${verdictReason ? ` — ${verdictReason}` : ""}` : "";
  return [text, analysisText, verdict].filter((p) => p && String(p).trim()).join("\n\n").trim();
}
