import "server-only";
import webpush from "web-push";

let vapidConfigured = false;
function ensureVapid() {
  if (vapidConfigured) return;
  const subject = process.env.VAPID_SUBJECT;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!subject || !publicKey || !privateKey) {
    throw new Error(
      "VAPID_SUBJECT / NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY belum lengkap di " +
      ".env.local / Vercel (lihat README)."
    );
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
}

// isDead = 404/410 (endpoint gone), so the caller prunes the row; other failures aren't.
export async function sendPush(subscriptionRow, payload) {
  ensureVapid();
  const subscription = {
    endpoint: subscriptionRow.endpoint,
    keys: { p256dh: subscriptionRow.p256dh, auth: subscriptionRow.auth_key },
  };
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload), {
      TTL: 60 * 60 * 12,
      timeout: 8000, // one hanging push service can't stall the cron's time budget
    });
    return { ok: true };
  } catch (e) {
    const statusCode = e?.statusCode;
    const isDead = statusCode === 404 || statusCode === 410;
    console.error(
      `push send failed (endpoint ...${subscriptionRow.endpoint.slice(-12)}, status ${statusCode ?? "?"}):`,
      e?.body || e?.message || e
    );
    return { ok: false, isDead };
  }
}
