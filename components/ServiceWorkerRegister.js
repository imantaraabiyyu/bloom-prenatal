"use client";
import { useEffect } from "react";

// Registering doesn't ask for permission; subscribing is opt-in (lib/push.js).
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch((e) => {
      console.error("Gagal mendaftarkan service worker:", e);
    });
  }, []);
  return null;
}
