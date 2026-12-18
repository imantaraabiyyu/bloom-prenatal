import { describe, it, expect } from "vitest";
import {
  KICK_GOAL, SESSION_SECONDS, kickCount, elapsedSeconds, ringProgress, ringPoint, addKick, undoKick,
  finalizeIfExpired, sessionSummary, dailyKickStatus, kickStatusText, weeklyKickSeries, needsKickReminder,
  formatClock, formatDuration,
} from "@/lib/kicks";

const T0 = Date.parse("2026-12-18T12:00:00.000Z"); // 19:00 WIB
const TODAY = "2026-12-18";
const min = (n) => n * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const session = (over = {}) => ({ date: TODAY, started_at: iso(T0), ended_at: null, kick_offsets: [], ...over });
const tenKicks = (spacing = 60) => Array.from({ length: 10 }, (_, i) => (i + 1) * spacing);

describe("elapsed time and the ring", () => {
  it("derives elapsed seconds from timestamps, capped at 2 hours", () => {
    expect(elapsedSeconds(session(), T0 + 90_500)).toBe(90);
    expect(elapsedSeconds(session(), T0 + min(500))).toBe(SESSION_SECONDS);
    expect(elapsedSeconds(session({ ended_at: iso(T0 + min(23)) }), T0 + min(90))).toBe(23 * 60);
    expect(elapsedSeconds(session(), T0 - 5000)).toBe(0);
    expect(ringProgress(session(), T0 + min(60))).toBe(0.5);
  });

  it("puts 30 / 60 / 90 menit at right / bottom / left like the reference dial", () => {
    expect(ringPoint(30, 100, 100, 80)).toEqual({ x: 180, y: 100 });
    expect(ringPoint(60, 100, 100, 80)).toEqual({ x: 100, y: 180 });
    expect(ringPoint(90, 100, 100, 80)).toEqual({ x: 20, y: 100 });
    expect(ringPoint(0, 100, 100, 80)).toEqual({ x: 100, y: 20 });
  });
});

describe("addKick / undoKick", () => {
  it("records the second offset of each tap and flags the 10th", () => {
    const r = addKick(session({ kick_offsets: [5, 20] }), T0 + 42_300);
    expect(r).toEqual({ offsets: [5, 20, 42], kicks: 3, reachedGoal: false });
    const tenth = addKick(session({ kick_offsets: tenKicks().slice(0, 9) }), T0 + min(12));
    expect(tenth.kicks).toBe(KICK_GOAL);
    expect(tenth.reachedGoal).toBe(true);
  });

  it("ignores a double tap under a second apart, taps after 2 hours or on a finished session", () => {
    expect(addKick(session({ kick_offsets: [42] }), T0 + 42_900).rejected).toBe("too_fast");
    expect(addKick(session({ kick_offsets: [42] }), T0 + 43_000).kicks).toBe(2);
    expect(addKick(session(), T0 + (SESSION_SECONDS + 1) * 1000).rejected).toBe("expired");
    expect(addKick(session({ ended_at: iso(T0 + 1000) }), T0 + 500).rejected).toBe("expired");
    expect(addKick(session({ kick_offsets: Array.from({ length: 200 }, (_, i) => i) }), T0 + min(10)).rejected).toBe("full");
  });

  it("undo drops only the last tap and is safe on an empty session", () => {
    expect(undoKick(session({ kick_offsets: [3, 9, 15] }))).toEqual([3, 9]);
    expect(undoKick(session())).toEqual([]);
    expect(kickCount({})).toBe(0);
  });
});

describe("finalizeIfExpired / sessionSummary", () => {
  it("closes a forgotten session at exactly start + 2h", () => {
    expect(finalizeIfExpired(session(), T0 + min(119))).toBe(null);
    expect(finalizeIfExpired(session({ ended_at: iso(T0) }), T0 + min(500))).toBe(null);
    expect(finalizeIfExpired(session({ kick_offsets: [10, 20] }), T0 + min(300)))
      .toEqual({ ended_at: iso(T0 + min(120)), end_reason: "timeout" });
    expect(finalizeIfExpired(session({ kick_offsets: tenKicks() }), T0 + min(300)).end_reason).toBe("goal");
  });

  it("reports time to the 10th movement", () => {
    const s = sessionSummary(session({ kick_offsets: tenKicks(138), ended_at: iso(T0 + 1380_000) }), T0 + min(30));
    expect(s).toEqual({ kicks: 10, seconds: 1380, metGoal: true, minutesToGoal: 23, running: false });
    expect(sessionSummary(session({ kick_offsets: tenKicks(3) }), T0 + min(1)).minutesToGoal).toBe(1);
    expect(sessionSummary(session({ kick_offsets: [5] }), T0 + min(1)).minutesToGoal).toBe(null);
  });
});

describe("dailyKickStatus (Buku KIA: 10 in 2h, retry, 12h → faskes)", () => {
  const opts = (nowMs, weeks = 30) => ({ todayIso: TODAY, nowMs, weeks });
  const under = (startMs, kicks = 6) => session({
    started_at: iso(startMs), ended_at: iso(startMs + min(120)), kick_offsets: Array.from({ length: kicks }, (_, i) => (i + 1) * 300),
  });

  it("none / running / ok", () => {
    expect(dailyKickStatus([], opts(T0))).toEqual({ state: "none" });
    expect(dailyKickStatus([session({ date: "2026-12-17", kick_offsets: tenKicks(), ended_at: iso(T0) })], opts(T0)).state).toBe("none");
    expect(dailyKickStatus([session({ kick_offsets: [4, 8] })], opts(T0 + min(5)))).toEqual({ state: "running", kicks: 2 });
    const ok = dailyKickStatus([under(T0 - min(300)), session({ kick_offsets: tenKicks(138), ended_at: iso(T0 + min(23)) })], opts(T0 + min(30)));
    expect(ok).toEqual({ state: "ok", minutesToGoal: 23 });
  });

  it("an expired-but-open session counts as finished", () => {
    const s = dailyKickStatus([session({ kick_offsets: [10, 20] })], opts(T0 + min(130)));
    expect(s.state).toBe("retry");
  });

  it("retry after an under-target session, with the attempt number", () => {
    const s = dailyKickStatus([under(T0 - min(300)), under(T0 - min(150), 4)], opts(T0));
    expect(s).toEqual({ state: "retry", attempts: 2, totalKicks: 10, soft: false });
    expect(kickStatusText(s).title).toContain("percobaan ke-2");
  });

  it("urgent when still under 10 in total after 12 hours or 6 tries, from week 28", () => {
    const first = T0 - min(12 * 60);
    expect(dailyKickStatus([under(first, 3), under(first + min(130), 2)], opts(T0)).state).toBe("urgent");
    const six = Array.from({ length: 6 }, (_, i) => under(T0 - min(130 * (6 - i)), 1));
    expect(dailyKickStatus(six, opts(T0)).state).toBe("urgent");
    // many movements in total → not urgent even after 12h
    expect(dailyKickStatus([under(first, 7), under(first + min(130), 7)], opts(T0)).state).toBe("retry");
  });

  it("never urgent before week 28 or without HPHT — soft retry instead", () => {
    const first = T0 - min(12 * 60);
    const s = dailyKickStatus([under(first, 2)], opts(T0, 24));
    expect(s).toMatchObject({ state: "retry", soft: true });
    expect(dailyKickStatus([under(first, 2)], opts(T0, null)).soft).toBe(true);
    expect(kickStatusText(s).body).toContain("28 minggu");
  });

  it("has text for every state", () => {
    for (const st of [{ state: "none" }, { state: "running", kicks: 3 }, { state: "ok", minutesToGoal: 9 }, { state: "retry", attempts: 1 }, { state: "urgent" }]) {
      const t = kickStatusText(st);
      expect(t.title.length).toBeGreaterThan(5);
      expect(["muted", "ok", "warn", "urgent"]).toContain(t.tone);
    }
    expect(kickStatusText({ state: "urgent" }).body).toMatch(/fasilitas kesehatan/);
    expect(kickStatusText({ state: "retry", attempts: 1 }).title).not.toContain("percobaan");
  });
});

describe("weeklyKickSeries", () => {
  it("gives 7 days oldest first, with gaps as zero", () => {
    const rows = [
      session({ date: "2026-12-12", kick_offsets: tenKicks(120), ended_at: iso(T0) }),
      session({ date: "2026-12-15", kick_offsets: [1, 2, 3], ended_at: iso(T0) }),
      session({ date: "2026-12-15", kick_offsets: tenKicks(30), ended_at: iso(T0) }),
      session({ date: "2026-12-01", kick_offsets: [1], ended_at: iso(T0) }),
    ];
    const series = weeklyKickSeries(rows, TODAY, T0);
    expect(series.map((d) => d.date)).toEqual(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    expect(series[0]).toEqual({ date: "2026-12-12", kicks: 10, met: true, bestMinutes: 20 });
    expect(series[1]).toEqual({ date: "2026-12-13", kicks: 0, met: false, bestMinutes: null });
    expect(series[3]).toEqual({ date: "2026-12-15", kicks: 13, met: true, bestMinutes: 5 });
  });

  it("crosses month boundaries", () => {
    expect(weeklyKickSeries([], "2027-01-02", T0)[0].date).toBe("2026-12-27");
  });
});

describe("needsKickReminder", () => {
  it("only prenatal, week 28+, not counted today", () => {
    expect(needsKickReminder({ mode: "prenatal", weeks: 30, countedToday: false })).toBe(true);
    expect(needsKickReminder({ mode: "prenatal", weeks: 28, countedToday: false })).toBe(true);
    expect(needsKickReminder({ mode: "prenatal", weeks: 27, countedToday: false })).toBe(false);
    expect(needsKickReminder({ mode: "prenatal", weeks: null, countedToday: false })).toBe(false);
    expect(needsKickReminder({ mode: "prenatal", weeks: 32, countedToday: true })).toBe(false);
    expect(needsKickReminder({ mode: "lactation", weeks: 32, countedToday: false })).toBe(false);
    expect(needsKickReminder({ mode: "regular", weeks: 32, countedToday: false })).toBe(false);
  });
});

describe("formatting", () => {
  it("clock and durations", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(1384)).toBe("23:04");
    expect(formatClock(3909)).toBe("1:05:09");
    expect(formatDuration(45)).toBe("45 dtk");
    expect(formatDuration(1384)).toBe("23 mnt");
    expect(formatDuration(3900)).toBe("1 jam 5 mnt");
    expect(formatDuration(7200)).toBe("2 jam");
  });
});
