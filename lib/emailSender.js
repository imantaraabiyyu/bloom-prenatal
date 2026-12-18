import "server-only";
import { Resend } from "resend";

// Last-resort fallback when push reached none of a user's devices; no-ops without a key.

let resendClient = null;
function getResendClient() {
  if (resendClient) return resendClient;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  resendClient = new Resend(apiKey);
  return resendClient;
}

// Never throws: there's nothing left to fall back to.
export async function sendReminderEmail(to, subject, text) {
  const client = getResendClient();
  if (!client) return false;
  // Resend's sandbox sender works without a verified domain; override via EMAIL_FROM.
  const from = process.env.EMAIL_FROM || "Bloom <onboarding@resend.dev>";
  try {
    const { error } = await client.emails.send({ from, to, subject, text });
    if (error) {
      console.error(`email fallback failed (to ...${to.slice(-12)}):`, error);
      return false;
    }
    return true;
  } catch (e) {
    console.error(`email fallback failed (to ...${to.slice(-12)}):`, e?.message || e);
    return false;
  }
}
