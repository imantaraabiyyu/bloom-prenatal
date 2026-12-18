// Kick counter (penghitung tendangan) — pure helpers for mom's fetal-movement
// sessions in prenatal mode. Used by app/dashboard/kicks/page.js (the
// interactive counter), the Dashboard's kick card (app/dashboard/page.js)
// and the 19:00 dinner push (app/api/cron/reminders/route.js). No I/O here.
//
// The rule follows Buku KIA (Kemenkes): from 28 weeks, count movements
// yourself — at least 10 within 2 hours. If not, try again in the next 2
// hours (up to 6 times); still under 10 within 12 hours → go to a health
// facility right away. General guidance, not a substitute for a check-up.
//
// A session row (supabase/migrations/*_kick_counter.sql) stores kick_offsets:
// whole seconds since started_at, one per tap. Count = length, time to the
// goal = the 10th offset, undo = drop the last one.

export const KICK_GOAL = 10;
export const SESSION_MINUTES = 120;
export const SESSION_SECONDS = SESSION_MINUTES * 60;
export const MAX_RETRIES = 6;
export const URGENT_WINDOW_HOURS = 12;
export const RECOMMENDED_FROM_WEEK = 28;
// The dial markers from the reference design (0/120 sits at the top).
export const RING_MARKERS = [30, 60, 90];

const toMs = (v) => (v == null ? null : typeof v === "number" ? v : Date.parse(v));

export function kickCount(session) {
  return Array.isArray(session?.kick_offsets) ? session.kick_offsets.length : 0;
}

// Seconds since the session started (capped at the 2-hour window; a finished
// session uses its ended_at). Always derived from timestamps, never from a
// ticking counter, so a backgrounded tab or sleeping phone can't drift.
export function elapsedSeconds(session, nowMs) {
  const start = toMs(session?.started_at);
  if (start == null || Number.isNaN(start)) return 0;
  const end = session?.ended_at ? toMs(session.ended_at) : nowMs;
  return Math.max(0, Math.min(SESSION_SECONDS, Math.floor((end - start) / 1000)));
}

// 0..1 share of the 2-hour dial that has passed.
export function ringProgress(session, nowMs) {
  return elapsedSeconds(session, nowMs) / SESSION_SECONDS;
}

// Where a "N menit" marker sits on a dial of radius r around (cx, cy):
// clockwise from the top, so 30 → right, 60 → bottom, 90 → left.
export function ringPoint(minutes, cx, cy, r) {
  const a = (minutes / SESSION_MINUTES) * 2 * Math.PI;
  const round = (n) => Math.round(n * 1000) / 1000;
  return { x: round(cx + r * Math.sin(a)), y: round(cy - r * Math.cos(a)) };
}

// One tap. Returns { offsets, kicks, reachedGoal } or { rejected } when the
// tap shouldn't count: "expired" (past the 2-hour window), "too_fast" (under
// a second after the previous tap — an accidental double tap), "full"
// (the 200-tap safety cap the DB also enforces).
export function addKick(session, nowMs) {
  const offsets = Array.isArray(session?.kick_offsets) ? session.kick_offsets : [];
  const start = toMs(session?.started_at);
  const sec = Math.floor((nowMs - start) / 1000);
  if (session?.ended_at || sec > SESSION_SECONDS) return { rejected: "expired" };
  if (offsets.length >= 200) return { rejected: "full" };
  const last = offsets[offsets.length - 1];
  if (last != null && sec - last < 1) return { rejected: "too_fast" };
  const next = [...offsets, Math.max(0, sec)];
  return { offsets: next, kicks: next.length, reachedGoal: next.length >= KICK_GOAL };
}

export function undoKick(session) {
  const offsets = Array.isArray(session?.kick_offsets) ? session.kick_offsets : [];
  return offsets.slice(0, -1);
}

// A running session left open past 2 hours (tab closed, phone locked) gets
// closed at exactly started_at + 2h. Returns the patch, or null if nothing
// to do.
export function finalizeIfExpired(session, nowMs) {
  if (!session || session.ended_at) return null;
  const start = toMs(session.started_at);
  if (nowMs - start < SESSION_SECONDS * 1000) return null;
  return {
    ended_at: new Date(start + SESSION_SECONDS * 1000).toISOString(),
    end_reason: kickCount(session) >= KICK_GOAL ? "goal" : "timeout",
  };
}

// What a session amounted to. minutesToGoal = minutes until the 10th
// movement (at least 1), or null if the goal wasn't reached.
export function sessionSummary(session, nowMs) {
  const kicks = kickCount(session);
  const tenth = kicks >= KICK_GOAL ? session.kick_offsets[KICK_GOAL - 1] : null;
  return {
    kicks,
    seconds: elapsedSeconds(session, nowMs),
    metGoal: kicks >= KICK_GOAL,
    minutesToGoal: tenth == null ? null : Math.max(1, Math.ceil(tenth / 60)),
    running: !session?.ended_at,
  };
}

// Today's overall picture from the member's sessions (any order):
//   none    — nothing counted today
//   running — a session is in progress
//   ok      — a session reached 10 within its 2 hours
//   retry   — under 10 so far; try again in the next 2 hours
//   urgent  — still under 10 movements in total, 12 hours after today's
//             first try (or after 6 tries) — Buku KIA says go now. Only
//             from week 28; earlier (or with no HPHT) it stays "retry"
//             with soft: true.
export function dailyKickStatus(sessions, { todayIso, nowMs, weeks = null } = {}) {
  const today = (sessions || []).filter((s) => s.date === todayIso);
  const running = today.find((s) => !s.ended_at && !finalizeIfExpired(s, nowMs));
  if (running) return { state: "running", kicks: kickCount(running) };
  const finished = today.filter((s) => s.ended_at || finalizeIfExpired(s, nowMs));
  if (finished.length === 0) return { state: "none" };

  const met = finished.map((s) => sessionSummary(s, nowMs)).filter((x) => x.metGoal);
  if (met.length) return { state: "ok", minutesToGoal: Math.min(...met.map((x) => x.minutesToGoal)) };

  const attempts = finished.length;
  const totalKicks = finished.reduce((n, s) => n + kickCount(s), 0);
  const firstStart = Math.min(...finished.map((s) => toMs(s.started_at)));
  const windowOver = nowMs - firstStart >= URGENT_WINDOW_HOURS * 3600 * 1000;
  const recommended = weeks != null && weeks >= RECOMMENDED_FROM_WEEK;
  if (totalKicks < KICK_GOAL && (windowOver || attempts >= MAX_RETRIES) && recommended) {
    return { state: "urgent", attempts, totalKicks };
  }
  return { state: "retry", attempts, totalKicks, soft: !recommended };
}

// UI text for a dailyKickStatus result: { tone, title, body }. tone is one
// of "muted" | "ok" | "warn" | "urgent" (CSS classes on the page and card).
export function kickStatusText(status) {
  switch (status?.state) {
    case "running":
      return { tone: "muted", title: `Sedang menghitung — ${status.kicks} gerakan`, body: "Lanjutkan sampai 10 gerakan atau 2 jam." };
    case "ok":
      return { tone: "ok", title: `✓ 10 gerakan dalam ${status.minutesToGoal} menit`, body: "Gerakan si kecil hari ini sudah memenuhi target." };
    case "retry":
      return {
        tone: "warn",
        title: `Belum 10 gerakan dalam 2 jam${status.attempts > 1 ? ` (percobaan ke-${status.attempts})` : ""}`,
        body: status.soft
          ? "Wajar di usia kehamilan ini, gerakan belum selalu teratur. Hitungan rutin dianjurkan mulai usia 28 minggu."
          : "Coba lagi 2 jam berikutnya — makan atau minum dulu, lalu berbaring miring ke kiri.",
      };
    case "urgent":
      return {
        tone: "urgent",
        title: "Belum 10 gerakan dalam 12 jam",
        body: "Segera ke fasilitas kesehatan (bidan, puskesmas, atau rumah sakit) untuk diperiksa.",
      };
    default:
      return { tone: "muted", title: "Belum dihitung hari ini", body: "Pilih waktu saat si kecil biasanya aktif, misalnya setelah makan." };
  }
}

function addDaysIso(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

// Last 7 days ending today, oldest first: { date, kicks (all sessions that
// day), met (any session reached 10), bestMinutes (fastest time to 10) }.
export function weeklyKickSeries(sessions, todayIso, nowMs = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysIso(todayIso, i - 6);
    const day = (sessions || []).filter((s) => s.date === date).map((s) => sessionSummary(s, nowMs));
    const met = day.filter((x) => x.metGoal);
    return {
      date,
      kicks: day.reduce((n, x) => n + x.kicks, 0),
      met: met.length > 0,
      bestMinutes: met.length ? Math.min(...met.map((x) => x.minutesToGoal)) : null,
    };
  });
}

// Should the 19:00 dinner push remind this member to count? Prenatal mode,
// week 28 or later (HPHT known), and no session started today.
export function needsKickReminder({ mode, weeks, countedToday }) {
  return mode === "prenatal" && weeks != null && weeks >= RECOMMENDED_FROM_WEEK && !countedToday;
}

// "1:05:09" / "23:04" — the running timer.
export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

// "45 dtk" / "23 mnt" / "1 jam 5 mnt" — durations in history.
export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} dtk`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} mnt`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} jam ${m % 60} mnt` : `${h} jam`;
}
