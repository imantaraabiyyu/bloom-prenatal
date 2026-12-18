import { describe, it, expect } from "vitest";
import {
  pickMissing, buildReminderBody, KICK_REMINDER_LEAD, KICK_REMINDER_CLAUSE, pickFallbackNudge, FALLBACK_NUDGES,
  greet, buildMorningBody, buildLunchBody, buildNightBody,
  pickMealFactFallback, MEAL_FACT_FALLBACKS, sumReminderResults,
  buildLimitWarningClause, WEIGHT_NUDGE_TEXT,
} from "@/lib/reminderLogic";

describe("pickMissing", () => {
  it("marks both missing when the user is in neither set", () => {
    expect(pickMissing(new Set(), new Set(), "u1")).toEqual({ missingMeal: true, missingVitamin: true });
  });

  it("marks only vitamin missing when the user logged a meal but no vitamin", () => {
    const meals = new Set(["u1", "u2"]);
    const vitamins = new Set(["u2"]);
    expect(pickMissing(meals, vitamins, "u1")).toEqual({ missingMeal: false, missingVitamin: true });
  });

  it("marks nothing missing when the user is in both sets", () => {
    const meals = new Set(["u1"]);
    const vitamins = new Set(["u1"]);
    expect(pickMissing(meals, vitamins, "u1")).toEqual({ missingMeal: false, missingVitamin: false });
  });
});

describe("buildReminderBody — kick counter reminder", () => {
  it("leads with the kick reminder when it's the only thing missing", () => {
    const body = buildReminderBody({ missingMeal: false, missingVitamin: false, missingKick: true, nudge: "Semangat!", name: "Bunda" });
    expect(body).toBe(`Hai Bunda, belum hitung tendangan si kecil hari ini. Semangat!`);
    expect(KICK_REMINDER_LEAD).toBe("Belum hitung tendangan si kecil hari ini.");
  });

  it("appends the kick clause after the nudge alongside other missing items, before a limit warning", () => {
    const body = buildReminderBody({
      missingMeal: true, missingVitamin: false, missingKick: true, nudge: "Semangat!", limitWarning: "⚠️ Gula.",
    });
    expect(body).toBe(`Belum catat menu hari ini. Semangat! ${KICK_REMINDER_CLAUSE} ⚠️ Gula.`);
  });

  it("is byte-identical to the old output when missingKick is absent or false", () => {
    const args = { missingMeal: true, missingVitamin: true, nudge: "Semangat!", name: "Sarah", limitWarning: "⚠️ X." };
    expect(buildReminderBody({ ...args, missingKick: false })).toBe(buildReminderBody(args));
    expect(buildReminderBody(args)).toBe("Hai Sarah, belum catat menu & minum vitamin hari ini. Semangat! ⚠️ X.");
  });
});

describe("buildReminderBody", () => {
  it("combines both when meal and vitamin are missing", () => {
    const body = buildReminderBody({ missingMeal: true, missingVitamin: true, nudge: "Semangat!" });
    expect(body).toContain("menu & minum vitamin");
    expect(body).toContain("Semangat!");
  });

  it("mentions only the meal when just the meal is missing", () => {
    const body = buildReminderBody({ missingMeal: true, missingVitamin: false, nudge: "Semangat!" });
    expect(body).toContain("Belum catat menu hari ini.");
    expect(body).not.toContain("vitamin");
  });

  it("mentions only the vitamin when just the vitamin is missing", () => {
    const body = buildReminderBody({ missingMeal: false, missingVitamin: true, nudge: "Semangat!" });
    expect(body).toContain("Belum minum vitamin hari ini.");
    expect(body).not.toContain("catat menu");
  });

  it("works without a nudge (falls back to just the lead line)", () => {
    const body = buildReminderBody({ missingMeal: true, missingVitamin: false, nudge: "" });
    expect(body).toBe("Belum catat menu hari ini.");
  });

  it("prefixes a personal greeting when a name is given", () => {
    const body = buildReminderBody({ missingMeal: true, missingVitamin: false, nudge: "Semangat!", name: "Sarah" });
    expect(body).toBe("Hai Sarah, belum catat menu hari ini. Semangat!");
  });

  // New case the dinner-slot trigger change unlocks: a user who logged
  // everything (both false) but is over a daily limit still gets a body
  // worth sending, via the new limitWarning param.
  it("appends the limit warning after the nudge, even when nothing is missing", () => {
    const body = buildReminderBody({
      missingMeal: false, missingVitamin: false, nudge: "Semangat!",
      limitWarning: "⚠️ Sudah melebihi batas harian Natrium hari ini.",
    });
    expect(body).toBe("Semua sudah tercatat hari ini! Semangat! ⚠️ Sudah melebihi batas harian Natrium hari ini.");
  });

  it("appends the limit warning alongside a missing-meal/vitamin lead too", () => {
    const body = buildReminderBody({
      missingMeal: true, missingVitamin: false, nudge: "Semangat!",
      limitWarning: "⚠️ Sudah melebihi batas harian Gula hari ini.",
    });
    expect(body).toBe("Belum catat menu hari ini. Semangat! ⚠️ Sudah melebihi batas harian Gula hari ini.");
  });

  it("omits the limit warning entirely when it's an empty string", () => {
    const body = buildReminderBody({ missingMeal: true, missingVitamin: false, nudge: "Semangat!", limitWarning: "" });
    expect(body).toBe("Belum catat menu hari ini. Semangat!");
  });
});

// Shared source of truth with the Dashboard's own warning banner
// (app/dashboard/page.js) — both driven by lib/nutrition.js's
// exceededLimitLabels.
describe("buildLimitWarningClause", () => {
  it("returns an empty string for no exceeded nutrients", () => {
    expect(buildLimitWarningClause([])).toBe("");
    expect(buildLimitWarningClause(undefined)).toBe("");
    expect(buildLimitWarningClause(null)).toBe("");
  });

  it("names a single exceeded nutrient", () => {
    expect(buildLimitWarningClause(["Natrium"])).toBe(
      "⚠️ Sudah melebihi batas harian Natrium hari ini — coba dikurangi dulu ya."
    );
  });

  it("joins multiple exceeded nutrients with a comma", () => {
    expect(buildLimitWarningClause(["Gula", "Natrium"])).toBe(
      "⚠️ Sudah melebihi batas harian Gula, Natrium hari ini — coba dikurangi dulu ya."
    );
  });
});

describe("greet", () => {
  it("uses the name when given", () => {
    expect(greet("Sarah", "Pagi")).toBe("Pagi, Sarah!");
  });

  it("falls back to a generic greeting when no name is set", () => {
    expect(greet(null, "Pagi")).toBe("Pagi!");
    expect(greet("", "Pagi")).toBe("Pagi!");
  });
});

describe("buildMorningBody / buildLunchBody / buildNightBody", () => {
  it("morning combines a greeting with the nudge", () => {
    expect(buildMorningBody({ name: "Sarah", nudge: "Semangat hari ini!" })).toBe("Pagi, Sarah! Semangat hari ini!");
    expect(buildMorningBody({ name: null, nudge: "Semangat hari ini!" })).toBe("Pagi! Semangat hari ini!");
  });

  // Regression guard: an existing caller that doesn't pass weightNudge at all
  // (the shape every call site used before this feature) must behave exactly
  // as before.
  it("morning omits the weight nudge entirely when not passed", () => {
    expect(buildMorningBody({ name: "Sarah", nudge: "Semangat hari ini!" })).toBe("Pagi, Sarah! Semangat hari ini!");
  });

  it("morning appends the weight nudge after the regular nudge when passed", () => {
    const body = buildMorningBody({ name: "Sarah", nudge: "Semangat hari ini!", weightNudge: WEIGHT_NUDGE_TEXT });
    expect(body).toBe(`Pagi, Sarah! Semangat hari ini! ${WEIGHT_NUDGE_TEXT}`);
  });

  it("morning omits the weight nudge when it's an empty string", () => {
    expect(buildMorningBody({ name: "Sarah", nudge: "Semangat hari ini!", weightNudge: "" }))
      .toBe("Pagi, Sarah! Semangat hari ini!");
  });

  it("lunch combines a greeting, the fixed nudge line, and a meal fact", () => {
    const body = buildLunchBody({ name: "Sarah", mealFact: "Protein penting hari ini." });
    expect(body).toContain("Siang, Sarah!");
    expect(body).toContain("Waktunya makan siang");
    expect(body).toContain("Protein penting hari ini.");
  });

  it("night combines a greeting, the sleep reminder, and the nudge", () => {
    const body = buildNightBody({ name: "Sarah", nudge: "Istirahat ya." });
    expect(body).toContain("Malam, Sarah!");
    expect(body).toContain("Waktunya istirahat");
    expect(body).toContain("Istirahat ya.");
  });
});

describe("pickFallbackNudge", () => {
  it("is deterministic for the same seed", () => {
    const a = pickFallbackNudge("user-1:2026-09-08");
    const b = pickFallbackNudge("user-1:2026-09-08");
    expect(a).toBe(b);
  });

  it("returns a real line from the bank", () => {
    const line = pickFallbackNudge("user-1:2026-09-08");
    expect(FALLBACK_NUDGES).toContain(line);
  });

  it("handles an empty/undefined seed without throwing", () => {
    expect(() => pickFallbackNudge(undefined)).not.toThrow();
    expect(FALLBACK_NUDGES).toContain(pickFallbackNudge(undefined));
  });
});

describe("pickMealFactFallback", () => {
  it("is deterministic for the same seed and returns a real bank line", () => {
    const a = pickMealFactFallback("user-1:2026-09-08");
    const b = pickMealFactFallback("user-1:2026-09-08");
    expect(a).toBe(b);
    expect(MEAL_FACT_FALLBACKS).toContain(a);
  });
});

// Covers the aggregation step app/api/cron/reminders/route.js runs after its
// per-user Promise.all settles (see the timeout fix -- concurrent per-user
// tasks return their own { sent, pruned, skipped } instead of mutating a
// shared counter mid-loop).
describe("sumReminderResults", () => {
  it("sums sent/pruned/skipped/emailed across multiple user results", () => {
    const results = [
      { sent: 2, pruned: 0, skipped: 0, emailed: 0 }, // user with 2 devices, both sent
      { sent: 0, pruned: 1, skipped: 0, emailed: 0 }, // user with 1 dead subscription, pruned
      { sent: 0, pruned: 0, skipped: 1, emailed: 0 }, // dinner slot: already logged, skipped
    ];
    expect(sumReminderResults(results)).toEqual({ sent: 2, pruned: 1, skipped: 1, emailed: 0 });
  });

  it("returns all zeros for an empty result list (e.g. no subscribers)", () => {
    expect(sumReminderResults([])).toEqual({ sent: 0, pruned: 0, skipped: 0, emailed: 0 });
  });

  it("handles a mix of successes, prunes, and skips in the same batch", () => {
    const results = [
      { sent: 1, pruned: 1, skipped: 0, emailed: 0 }, // one device sent, one pruned, same user
      { sent: 3, pruned: 0, skipped: 0, emailed: 0 },
      { sent: 0, pruned: 0, skipped: 1, emailed: 0 },
      { sent: 0, pruned: 0, skipped: 1, emailed: 0 },
    ];
    expect(sumReminderResults(results)).toEqual({ sent: 4, pruned: 1, skipped: 2, emailed: 0 });
  });

  it("sums emailed alongside the others when a user's push fully failed and the email fallback caught it", () => {
    const results = [
      { sent: 0, pruned: 1, skipped: 0, emailed: 1 }, // dead subscription, pruned, fallback email sent
      { sent: 2, pruned: 0, skipped: 0, emailed: 0 }, // another user, push worked fine
      { sent: 0, pruned: 0, skipped: 0, emailed: 0 }, // transient push failure, email fallback also failed/unset
    ];
    expect(sumReminderResults(results)).toEqual({ sent: 2, pruned: 1, skipped: 0, emailed: 1 });
  });

  it("doesn't throw on a missing/undefined input", () => {
    expect(() => sumReminderResults(undefined)).not.toThrow();
    expect(sumReminderResults(undefined)).toEqual({ sent: 0, pruned: 0, skipped: 0, emailed: 0 });
  });
});

describe("family modes: career clause + mode-aware fallbacks", async () => {
  const m = await import("@/lib/reminderLogic");

  it("adds the Career radar line to the morning body only when there are new items", () => {
    expect(m.buildCareerClause(0)).toBe("");
    expect(m.buildCareerClause(3)).toBe("💼 3 peluang baru di Career radar hari ini.");
    expect(m.buildMorningBody({ name: "Ayah", nudge: "Semangat!", careerClause: m.buildCareerClause(2) }))
      .toBe("Pagi, Ayah! Semangat! 💼 2 peluang baru di Career radar hari ini.");
    expect(m.buildMorningBody({ name: "Ayah", nudge: "Semangat!", weightNudge: m.WEIGHT_NUDGE_TEXT, careerClause: m.buildCareerClause(1) }))
      .toBe(`Pagi, Ayah! Semangat! ${m.WEIGHT_NUDGE_TEXT} 💼 1 peluang baru di Career radar hari ini.`);
  });

  it("keeps the original morning body when there's no career clause (regression)", () => {
    expect(m.buildMorningBody({ name: "Sarah", nudge: "Hai", weightNudge: "" })).toBe("Pagi, Sarah! Hai");
    expect(m.buildMorningBody({ name: null, nudge: "Hai", weightNudge: m.WEIGHT_NUDGE_TEXT })).toBe(`Pagi! Hai ${m.WEIGHT_NUDGE_TEXT}`);
  });

  it("prenatal stays the default bank; regular/lactation banks never mention pregnancy", () => {
    expect(m.pickFallbackNudge("seed-1")).toBe(m.pickFallbackNudge("seed-1", "prenatal"));
    expect(m.FALLBACK_NUDGES).toContain(m.pickFallbackNudge("seed-1"));
    for (const mode of ["regular", "lactation"]) {
      for (let i = 0; i < 40; i++) {
        expect(m.pickFallbackNudge(`u${i}`, mode)).not.toMatch(/hamil|trimester|rahim/i);
        expect(m.pickMealFactFallback(`d${i}`, mode)).not.toMatch(/hamil|trimester/i);
      }
    }
    expect(m.MEAL_FACT_FALLBACKS).toContain(m.pickMealFactFallback("x"));
    expect(m.FALLBACK_NUDGES_REGULAR).toContain(m.pickFallbackNudge("x", "regular"));
    expect(m.pickFallbackNudge("x", "unknown-mode")).toBe(m.pickFallbackNudge("x"));
  });
});
