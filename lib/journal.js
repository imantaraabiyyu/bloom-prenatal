// Moods stay emoji (not lucide icons): feelings read faster as emoji.
export const MOODS = [
  { key: "senang", emoji: "😊", label: "Senang" },
  { key: "tenang", emoji: "😌", label: "Tenang" },
  { key: "biasa", emoji: "😐", label: "Biasa" },
  { key: "cemas", emoji: "😟", label: "Cemas" },
  { key: "lelah", emoji: "😴", label: "Lelah" },
  { key: "mual", emoji: "🤢", label: "Mual" },
  { key: "sedih", emoji: "😢", label: "Sedih" },
];

export function moodMeta(key) {
  return MOODS.find((m) => m.key === key) || null;
}

export const JOURNAL_BUCKET = "journal-media";

// Under Supabase's ~50MB/file cap; keep in sync with file_size_limit in migrations.
export const MAX_ATTACHMENT_MB = 45;
export const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;

// Per-entry cap so a mass selection can't eat the 1GB free-tier storage.
export const MAX_ATTACHMENTS_PER_ENTRY = 10;

// Auto-stop so a forgotten mic can't grow past the file-size limit.
export const MAX_RECORDING_SECONDS = 600;

export const ATTACHMENT_KINDS = {
  photo: { label: "Foto", accept: "image/*", mimePrefix: "image/", icon: "🖼️" },
  video: { label: "Video", accept: "video/*", mimePrefix: "video/", icon: "🎬" },
  voice: { label: "Voice note", accept: "audio/*", mimePrefix: "audio/", icon: "🎙️" },
};

// Client-side mirror of the bucket's allowed_mime_types check.
export function isAcceptedMime(kind, mimeType) {
  const prefix = ATTACHMENT_KINDS[kind]?.mimePrefix;
  return !!prefix && typeof mimeType === "string" && mimeType.startsWith(prefix);
}

// Leading user_id segment is what storage RLS checks; keep in sync with migrations.
export function attachmentPath(userId, entryId, filename) {
  const safeName = (filename || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  return `${userId}/${entryId}/${Date.now()}-${safeName}`;
}

// Appends a transcribed draft below the user's own text instead of replacing it.
export function appendToNote(prev, text) {
  const add = String(text || "").trim();
  const base = String(prev || "").trim();
  if (!add) return prev || "";
  return base ? `${base}\n\n${add}` : add;
}

// Saved voice notes that can be fetched back from storage for transcription.
export function transcribableVoiceAttachments(attachments) {
  return (attachments || []).filter((a) => a && a.kind === "voice" && a.storage_path);
}
