"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AppNav from "@/components/AppNav";
import ConfirmButton from "@/components/ConfirmButton";
import { useMember } from "@/lib/useMember";
import { todayISO } from "@/lib/nutrition";
import { computeGestationalAge, formatDateID } from "@/lib/pregnancy";
import {
  KICK_GOAL, SESSION_MINUTES, RING_MARKERS, RECOMMENDED_FROM_WEEK, kickCount, elapsedSeconds, ringProgress, ringPoint,
  addKick, undoKick, finalizeIfExpired, sessionSummary, dailyKickStatus, kickStatusText, weeklyKickSeries,
  formatClock, formatDuration,
} from "@/lib/kicks";
import { ArrowLeft, Undo2, Square, AlertTriangle, Trash2, Info } from "lucide-react";

// Penghitung tendangan — mom's fetal-movement counter (prenatal mode only;
// opened from the Dashboard's kick card). Tap the foot to start a session,
// then once per movement. The ring fills over 2 hours; the session ends at
// the 10th movement or at 2 hours (Buku KIA's "10 gerakan dalam 2 jam" —
// rules and wording live in lib/kicks.js). Sessions are saved to
// kick_sessions, so a running count survives a reload or closed tab.

const SIZE = 320;
const HEIGHT = 330;
const C = SIZE / 2;
const RING_R = 106;
const LABEL_R = 140;
const CIRC = 2 * Math.PI * RING_R;

// A footprint: sole (wide ball, inner arch, round heel) plus five toes on
// an arc that follows the ball of the foot (centre ≈ 30.5,31, radius 11),
// shrinking toward the little toe. Each toe sits at radius 11 + r + 2.8 and
// neighbours are spaced r1 + r2 + 2.8 apart, so with the 2px stroke there's
// an even ~0.8 gap everywhere — no outline touches another or the sole.
function FootIcon({ size = 64 }) {
  return (
    <svg width={size} height={size} viewBox="7 6.3 52 56" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M31 21C38 21 42.5 26 41.6 33C40.9 38.6 37.8 42.2 36.6 47.5C35.2 54 31.6 59.5 25.8 59.5C20.6 59.5 18.2 55.4 19.2 50.6C20 46.6 23.2 43.8 23 39.6C22.8 36 19.4 33.6 19.6 29C19.8 24.2 24.4 21 31 21Z" />
      <ellipse cx="24.2" cy="13.7" rx="3.8" ry="4.6" transform="rotate(-20 24.2 13.7)" />
      <circle cx="34" cy="14.7" r="2.9" />
      <circle cx="41.1" cy="18.8" r="2.4" />
      <circle cx="45.2" cy="25.1" r="2" />
      <circle cx="46" cy="31.8" r="1.7" />
    </svg>
  );
}

function timeID(isoTs) {
  return new Date(isoTs).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

export default function KickCounterPage() {
  const router = useRouter();
  const member = useMember();
  const { supabase } = member;
  const today = todayISO();

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null); // id of the session that just ended
  const [noteDrafts, setNoteDrafts] = useState({});
  const [noteSaved, setNoteSaved] = useState({});
  const [pulse, setPulse] = useState(0);
  const saveChain = useRef(Promise.resolve());
  const lastTap = useRef(0);

  const hpht = member.profile?.hpht || null;
  const ga = hpht ? computeGestationalAge(hpht, today) : null;
  const weeks = ga ? ga.weeks : null;

  // Prenatal-mode only: dad, kid, or mom in Menyusui/Reguler go back.
  useEffect(() => {
    if (!member.loading && member.mode && member.mode !== "prenatal") router.replace("/dashboard");
  }, [member.loading, member.mode, router]);

  const load = useCallback(async () => {
    if (!member.user) return;
    const { data, error: e } = await supabase.from("kick_sessions").select("*")
      .eq("user_id", member.user.id).order("started_at", { ascending: false }).limit(60);
    if (e) { setError("Gagal memuat riwayat. Coba muat ulang halaman."); setLoading(false); return; }
    let rows = data || [];
    // A session left running past 2 hours (tab closed) is closed at start + 2h.
    const open = rows.find((s) => !s.ended_at);
    const patch = open && finalizeIfExpired(open, Date.now());
    if (patch) {
      await supabase.from("kick_sessions").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", open.id);
      rows = rows.map((s) => (s.id === open.id ? { ...s, ...patch } : s));
    }
    setSessions(rows);
    setLoading(false);
  }, [member.user, supabase]);

  useEffect(() => {
    if (member.loading || !member.user) return;
    load();
  }, [member.loading, member.user, load]);

  const active = sessions.find((s) => !s.ended_at) || null;

  // Re-render every second while counting (the time itself is always
  // derived from started_at, so a sleeping phone can't drift).
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);

  function queueSave(id, patch, rollback) {
    saveChain.current = saveChain.current.then(async () => {
      const { error: e } = await supabase.from("kick_sessions")
        .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
      if (e) {
        setError("Gagal menyimpan. Periksa koneksi lalu coba lagi.");
        if (rollback) setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, ...rollback } : s)));
      }
    });
    return saveChain.current;
  }

  const finish = useCallback((session, reason, endedAtMs = Date.now()) => {
    const patch = { ended_at: new Date(endedAtMs).toISOString(), end_reason: reason };
    setSessions((prev) => prev.map((s) => (s.id === session.id ? { ...s, ...patch } : s)));
    setResult(session.id);
    queueSave(session.id, patch, { ended_at: null, end_reason: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  // Auto-end at the 2-hour mark.
  useEffect(() => {
    if (!active) return;
    const patch = finalizeIfExpired(active, now);
    if (patch) finish(active, patch.end_reason, Date.parse(patch.ended_at));
  }, [active, now, finish]);

  function buzz() {
    try { navigator.vibrate?.(25); } catch (e) { /* not supported */ }
    setPulse((p) => p + 1);
  }

  async function start() {
    setError("");
    setResult(null);
    setBusy(true);
    const startedAt = new Date().toISOString();
    const { data, error: e } = await supabase.from("kick_sessions")
      .insert({ user_id: member.user.id, date: today, started_at: startedAt, kick_offsets: [] }).select().maybeSingle();
    setBusy(false);
    if (e) {
      // Another tab/device already has a session running — pick it up.
      if (e.code === "23505") { await load(); return; }
      setError("Gagal memulai. Periksa koneksi lalu coba lagi.");
      return;
    }
    setNow(Date.now());
    setSessions((prev) => [data, ...prev]);
    buzz();
  }

  function tap() {
    if (busy || loading) return;
    if (!active) { start(); return; }
    const t = Date.now();
    if (t - lastTap.current < 700) return; // finger bounce
    const r = addKick(active, t);
    if (r.rejected) return;
    lastTap.current = t;
    setError("");
    buzz();
    const before = active.kick_offsets;
    setSessions((prev) => prev.map((s) => (s.id === active.id ? { ...s, kick_offsets: r.offsets } : s)));
    if (r.reachedGoal) {
      const patch = { kick_offsets: r.offsets, ended_at: new Date(t).toISOString(), end_reason: "goal" };
      setSessions((prev) => prev.map((s) => (s.id === active.id ? { ...s, ...patch } : s)));
      setResult(active.id);
      queueSave(active.id, patch, { kick_offsets: before, ended_at: null, end_reason: null });
    } else {
      queueSave(active.id, { kick_offsets: r.offsets }, { kick_offsets: before });
    }
  }

  function undo() {
    if (!active || kickCount(active) === 0) return;
    const before = active.kick_offsets;
    const offsets = undoKick(active);
    setSessions((prev) => prev.map((s) => (s.id === active.id ? { ...s, kick_offsets: offsets } : s)));
    queueSave(active.id, { kick_offsets: offsets }, { kick_offsets: before });
  }

  async function saveNote(id) {
    const draft = noteDrafts[id];
    const s = sessions.find((x) => x.id === id);
    if (draft === undefined || !s || draft === (s.note || "")) return;
    setSessions((prev) => prev.map((x) => (x.id === id ? { ...x, note: draft } : x)));
    const { error: e } = await supabase.from("kick_sessions").update({ note: draft, updated_at: new Date().toISOString() }).eq("id", id);
    setNoteSaved((p) => ({ ...p, [id]: e ? "Gagal menyimpan" : "Tersimpan" }));
  }

  async function remove(id) {
    const { error: e } = await supabase.from("kick_sessions").delete().eq("id", id);
    if (e) { setError("Gagal menghapus. Coba lagi."); return; }
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (result === id) setResult(null);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const status = useMemo(() => dailyKickStatus(sessions, { todayIso: today, nowMs: now, weeks }), [sessions, today, now, weeks]);
  const statusText = kickStatusText(status);
  const series = useMemo(() => weeklyKickSeries(sessions, today, now), [sessions, today, now]);
  const history = sessions.filter((s) => s.ended_at).slice(0, 30);
  const justEnded = result ? sessions.find((s) => s.id === result && s.ended_at) : null;

  const kicks = active ? kickCount(active) : 0;
  const progress = active ? ringProgress(active, now) : 0;
  const elapsed = active ? elapsedSeconds(active, now) : 0;

  if (member.loading || (member.mode && member.mode !== "prenatal")) {
    return <div className="wrap"><AppNav member={member} onLogout={() => {}} /></div>;
  }

  const maxBar = Math.max(KICK_GOAL + 2, ...series.map((d) => d.kicks));

  return (
    <div className="wrap">
      <AppNav member={member} onLogout={handleLogout} />

      <div className="bloom-header kick-header">
        <Link href="/dashboard" className="kick-back"><ArrowLeft size={16} /> Dashboard</Link>
        <p className="bloom-eyebrow">Kehamilan{weeks != null ? ` · minggu ke-${weeks}` : ""}</p>
        <h1 className="bloom-title">Penghitung tendangan</h1>
      </div>

      <section className="panel kick-stage" aria-label="Penghitung tendangan">
        <p className="kick-prompt" aria-live="polite">
          {active
            ? "Sentuh kaki setiap kali si kecil bergerak"
            : "Sentuh gambar kaki untuk mulai menghitung tendangan"}
        </p>

        <div className="kick-dial">
          <svg viewBox={`0 0 ${SIZE} ${HEIGHT}`} className="kick-ring" aria-hidden="true">
            <circle cx={C} cy={C} r={RING_R} className="kick-ring-track" />
            {[0, ...RING_MARKERS].map((m) => {
              const a = ringPoint(m, C, C, RING_R - 9);
              const b = ringPoint(m, C, C, RING_R + 9);
              return <line key={m} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="kick-ring-tick" />;
            })}
            {active && (
              <circle cx={C} cy={C} r={RING_R} className="kick-ring-progress"
                strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - progress)}
                transform={`rotate(-90 ${C} ${C})`} />
            )}
            {RING_MARKERS.map((m) => {
              const p = ringPoint(m, C, C, LABEL_R);
              const passed = active && elapsed >= m * 60;
              return (
                <text key={m} x={p.x} y={p.y - 4} className={`kick-ring-label ${passed ? "passed" : ""}`} textAnchor="middle">
                  <tspan x={p.x} className="kick-ring-label-num">{m}</tspan>
                  <tspan x={p.x} dy="15">menit</tspan>
                </text>
              );
            })}
          </svg>

          <button type="button" className={`kick-foot ${active ? "running" : ""}`} onClick={tap} disabled={busy || loading}
            aria-label={active ? `Catat gerakan. Sudah ${kicks} dari ${KICK_GOAL}` : "Mulai menghitung tendangan"}>
            <span key={pulse} className={pulse ? "kick-ripple" : ""} aria-hidden="true" />
            {active ? (
              <>
                <span className="kick-count">{kicks}<span className="kick-count-goal">/{KICK_GOAL}</span></span>
                <span className="kick-foot-small"><FootIcon size={26} /></span>
                <span className="kick-clock">{formatClock(elapsed)}</span>
              </>
            ) : (
              <>
                <FootIcon size={66} />
                <span className="kick-start">{loading ? "Memuat…" : "Mulai"}</span>
              </>
            )}
          </button>
        </div>

        <div className="kick-dots" aria-hidden="true">
          {Array.from({ length: KICK_GOAL }, (_, i) => (
            <span key={i} className={`kick-dot ${i < kicks ? "on" : ""}`} />
          ))}
        </div>

        {active && (
          <div className="kick-controls">
            <button type="button" className="manual-form-cancel" onClick={undo} disabled={kicks === 0}>
              <Undo2 size={14} /> Batalkan tap terakhir
            </button>
            <ConfirmButton className="manual-form-cancel" confirmLabel="Ya, selesai"
              note={kicks < KICK_GOAL ? `Baru ${kicks} gerakan.` : undefined}
              onConfirm={() => finish(active, "manual")}>
              <Square size={13} /> Selesai
            </ConfirmButton>
          </div>
        )}

        {error && <div className="error-box kick-error"><AlertTriangle size={13} /> {error}</div>}

        {justEnded && (() => {
          const sum = sessionSummary(justEnded, now);
          return (
            <div className={`kick-result ${sum.metGoal ? "ok" : "warn"}`} role="status">
              <strong>
                {sum.metGoal
                  ? `🎉 Target tercapai: ${KICK_GOAL} gerakan dalam ${sum.minutesToGoal} menit`
                  : `${sum.kicks} gerakan dalam ${formatDuration(sum.seconds)}`}
              </strong>
              {!sum.metGoal && <span>{kickStatusText(status).body}</span>}
              <label className="extra-nutrient-label" htmlFor={`note-${justEnded.id}`}>Catatan (opsional)</label>
              <input id={`note-${justEnded.id}`} className="profile-input" maxLength={200}
                placeholder="Mis. setelah makan, posisi miring kiri"
                value={noteDrafts[justEnded.id] ?? justEnded.note ?? ""}
                onChange={(e) => { setNoteDrafts((p) => ({ ...p, [justEnded.id]: e.target.value })); setNoteSaved((p) => ({ ...p, [justEnded.id]: "" })); }}
                onBlur={() => saveNote(justEnded.id)} />
              {noteSaved[justEnded.id] && <span className="kick-saved">{noteSaved[justEnded.id]}</span>}
            </div>
          );
        })()}
      </section>

      <div className={`kick-status tone-${statusText.tone}`} aria-live="polite">
        {statusText.tone === "urgent" && <AlertTriangle size={18} />}
        <div>
          <strong>Hari ini: {statusText.title}</strong>
          <span>{statusText.body}</span>
        </div>
      </div>

      {(weeks == null || weeks < RECOMMENDED_FROM_WEEK) && (
        <p className="format-hint">
          <Info size={14} />
          <span>
            {weeks == null
              ? <>HPHT belum diset, jadi usia kehamilan belum diketahui. Atur di <Link href="/dashboard/profile">Profil</Link>.</>
              : <>Usia kehamilan {weeks} minggu. Hitungan rutin dianjurkan mulai {RECOMMENDED_FROM_WEEK} minggu, tapi boleh dicoba kapan saja.</>}
          </span>
        </p>
      )}

      <section className="panel kick-week">
        <h2>7 hari terakhir</h2>
        <svg viewBox="0 0 320 150" className="kick-chart" role="img"
          aria-label={`Total gerakan per hari: ${series.map((d) => `${d.date} ${d.kicks}`).join(", ")}`}>
          {(() => {
            const top = 18; const bottom = 122; const h = bottom - top;
            const goalY = bottom - (KICK_GOAL / maxBar) * h;
            return (
              <>
                <line x1="8" x2="312" y1={goalY} y2={goalY} className="kick-chart-goal" />
                <text x="312" y={goalY - 4} textAnchor="end" className="kick-chart-goal-label">target {KICK_GOAL}</text>
                {series.map((d, i) => {
                  const x = 14 + i * 43;
                  const bh = d.kicks ? Math.max(4, (d.kicks / maxBar) * h) : 0;
                  const isToday = d.date === today;
                  return (
                    <g key={d.date}>
                      {d.kicks > 0 && <rect x={x} y={bottom - bh} width="30" height={bh} rx="6" className={`kick-bar ${d.met ? "met" : ""}`} />}
                      {d.kicks > 0 && <text x={x + 15} y={bottom - bh - 5} textAnchor="middle" className="kick-bar-val">{d.kicks}</text>}
                      <text x={x + 15} y="142" textAnchor="middle" className={`kick-bar-day ${isToday ? "today" : ""}`}>
                        {isToday ? "Hari ini" : new Date(d.date + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short" })}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          })()}
        </svg>
        <p className="kick-legend"><span className="kick-swatch met" /> target tercapai <span className="kick-swatch" /> belum</p>
      </section>

      <section className="panel kick-history">
        <h2>Riwayat</h2>
        {history.length === 0 ? (
          <p className="kick-empty">{loading ? "Memuat…" : "Belum ada sesi. Hasil hitunganmu akan muncul di sini."}</p>
        ) : (
          <ul className="kick-list">
            {history.map((s) => {
              const sum = sessionSummary(s, now);
              return (
                <li key={s.id} className="kick-row">
                  <div className={`kick-row-badge ${sum.metGoal ? "met" : ""}`}>{sum.kicks}</div>
                  <div className="kick-row-body">
                    <div className="kick-row-title">
                      {sum.metGoal
                        ? `${KICK_GOAL} gerakan dalam ${sum.minutesToGoal} mnt`
                        : `${sum.kicks} gerakan · ${formatDuration(sum.seconds)}${s.end_reason === "manual" ? " (dihentikan)" : ""}`}
                    </div>
                    <div className="kick-row-meta">{formatDateID(s.date)} · {timeID(s.started_at)}</div>
                    <input className="kick-row-note" maxLength={200} placeholder="Tambah catatan…" aria-label="Catatan sesi"
                      value={noteDrafts[s.id] ?? s.note ?? ""}
                      onChange={(e) => { setNoteDrafts((p) => ({ ...p, [s.id]: e.target.value })); setNoteSaved((p) => ({ ...p, [s.id]: "" })); }}
                      onBlur={() => saveNote(s.id)} />
                    {noteSaved[s.id] && <span className="kick-saved">{noteSaved[s.id]}</span>}
                  </div>
                  <ConfirmButton className="kick-row-del" title="Hapus sesi" onConfirm={() => remove(s.id)}>
                    <Trash2 size={14} />
                  </ConfirmButton>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="format-hint kick-disclaimer">
        <Info size={14} />
        <span>
          Panduan umum dari Buku KIA (Kemenkes): mulai usia {RECOMMENDED_FROM_WEEK} minggu, minimal {KICK_GOAL} gerakan
          dalam {SESSION_MINUTES / 60} jam. Ini bukan pengganti pemeriksaan — gerakan yang jelas berkurang dari biasanya
          juga alasan untuk segera menghubungi bidan atau dokter.
        </span>
      </p>
    </div>
  );
}
