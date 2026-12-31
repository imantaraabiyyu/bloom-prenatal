"use client";

export function isPushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
}

// Standard base64url VAPID key → Uint8Array conversion Web Push requires.
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export async function getPushState() {
  if (!isPushSupported()) return { supported: false, permission: "default", subscribed: false };
  const permission = Notification.permission;
  const registration = await navigator.serviceWorker.ready.catch(() => null);
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  return { supported: true, permission, subscribed: !!subscription };
}

// Throws with a message the panel shows directly.
export async function subscribeToPush() {
  if (!isPushSupported()) throw new Error("Push notification tidak didukung di browser ini.");
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) throw new Error("NEXT_PUBLIC_VAPID_PUBLIC_KEY belum diisi (lihat README).");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Izin notifikasi ditolak. Aktifkan lagi lewat pengaturan situs di browser kamu."
        : "Izin notifikasi belum diberikan."
    );
  }
  return subscribeAndSave(publicKey);
}

// Only for an origin that already has permission: never shows a browser prompt.
export async function resubscribeIfGranted() {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) return false;
  try {
    await subscribeAndSave(publicKey);
    return true;
  } catch (e) {
    console.warn("Silent push resubscribe failed:", e);
    return false;
  }
}

async function subscribeAndSave(publicKey) {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });

  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || "Gagal menyimpan langganan notifikasi.");
  }
  return subscription;
}

export async function unsubscribeFromPush() {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.ready.catch(() => null);
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  await fetch("/api/push/subscribe", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });
}
