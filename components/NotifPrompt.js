"use client";
import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, Share, AlertTriangle, CheckCircle2 } from "lucide-react";
import { isPushSupported, getPushState, subscribeToPush, resubscribeIfGranted } from "@/lib/push";
import {
  decideNotifPrompt, readPromptPrefs, writePromptPrefs, snoozeUntilFrom, detectIos, detectStandalone,
} from "@/lib/notifPrompt";

const COPY = {
  ask: {
    Icon: Bell,
    title: "Nyalakan pengingat harian?",
    body: "Bloom bisa mengingatkanmu tiap hari: sapaan pagi, ajakan makan siang, pengingat mencatat menu & vitamin " +
      "pukul 19:00 kalau belum dicatat, dan pengingat istirahat sebelum tidur.",
  },
  denied: {
    Icon: BellOff,
    title: "Notifikasi sedang diblokir",
    body: "Izin notifikasi untuk Bloom diblokir di browser ini. Buka pengaturan situs (biasanya ikon gembok di " +
      "address bar), ubah Notifikasi menjadi Izinkan, lalu muat ulang halaman.",
  },
  "ios-install": {
    Icon: Share,
    title: "Pasang Bloom dulu untuk notifikasi",
    body: "Di iPhone/iPad, notifikasi hanya bisa muncul kalau Bloom dibuka dari Layar Utama (iOS 16.4 ke atas). " +
      "Ketuk tombol Share di Safari → Add to Home Screen, lalu buka Bloom dari ikon barunya.",
  },
};

// Mounted by AppNav; `ready` waits for the member to load so it never flashes mid-redirect.
export default function NotifPrompt({ ready }) {
  const [variant, setVariant] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const decided = useRef(false);

  useEffect(() => {
    if (!ready || decided.current) return;
    decided.current = true;
    let cancelled = false;
    (async () => {
      const supported = isPushSupported();
      const state = supported ? await getPushState() : { permission: "default", subscribed: false };
      if (cancelled) return;
      const decision = decideNotifPrompt({
        supported,
        permission: state.permission,
        subscribed: state.subscribed,
        isIos: detectIos(navigator),
        isStandalone: detectStandalone(window),
        prefs: readPromptPrefs(),
        now: Date.now(),
      });
      if (decision === "resubscribe") resubscribeIfGranted();
      else if (COPY[decision]) setVariant(decision);
    })();
    return () => { cancelled = true; };
  }, [ready]);

  function close() {
    setVariant(null);
  }
  function snooze() {
    if (busy) return;
    writePromptPrefs({ snoozeUntil: snoozeUntilFrom() });
    close();
  }
  function neverAsk() {
    writePromptPrefs({ neverAsk: true });
    close();
  }
  async function enable() {
    setError("");
    setBusy(true);
    try {
      await subscribeToPush();
      writePromptPrefs({ optedOut: false, neverAsk: false, snoozeUntil: 0 });
      setDone(true);
      setTimeout(close, 1400);
    } catch (e) {
      setError(e.message);
      if (typeof Notification !== "undefined" && Notification.permission === "denied") setVariant("denied");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!variant || done) return;
    const onKey = (e) => { if (e.key === "Escape") snooze(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [variant, busy, done]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!variant) return null;
  const { Icon, title, body } = COPY[variant];

  return (
    <div className="notif-prompt-backdrop" onClick={(e) => { if (e.target === e.currentTarget) snooze(); }}>
      <div className="notif-prompt-card panel" role="dialog" aria-modal="true" aria-labelledby="notif-prompt-title">
        <div className="notif-prompt-icon"><Icon size={22} /></div>
        {done ? (
          <h2 id="notif-prompt-title" className="notif-prompt-title">
            <CheckCircle2 size={18} /> Pengingat aktif
          </h2>
        ) : (
          <>
            <h2 id="notif-prompt-title" className="notif-prompt-title">{title}</h2>
            <p className="notif-prompt-body">{body}</p>
            {error && <div className="error-box"><AlertTriangle size={13} /> {error}</div>}
            <div className="notif-prompt-actions">
              {variant === "ask" && (
                <button className="manual-form-save" onClick={enable} disabled={busy} autoFocus>
                  {busy ? "Memproses…" : "Aktifkan"}
                </button>
              )}
              <button className="manual-form-cancel" onClick={snooze} disabled={busy} autoFocus={variant !== "ask"}>
                Nanti saja
              </button>
            </div>
            <button className="notif-prompt-never" onClick={neverAsk} disabled={busy}>
              Jangan tanya lagi
            </button>
          </>
        )}
      </div>
    </div>
  );
}
