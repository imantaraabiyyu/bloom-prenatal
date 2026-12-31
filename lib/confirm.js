// Heading and button tone for the ConfirmButton modal.
const DANGER_WORDS = /\b(hapus|keluarkan|keluar)\b/i;

export function confirmCopy({ confirmTitle, title, confirmLabel, tone } = {}) {
  const heading = confirmTitle || (title ? `${title}?` : "Lanjutkan?");
  const resolvedTone = tone || (DANGER_WORDS.test(confirmLabel || "") ? "danger" : "primary");
  return { heading, tone: resolvedTone };
}
