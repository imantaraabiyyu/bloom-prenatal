import { describe, it, expect, vi } from "vitest";
import { resolveEffectiveGoals } from "@/lib/nutrition";

// lib/gemini.js starts with `import "server-only"` — a marker package whose
// default export throws unconditionally outside of Next.js's own
// react-server bundling condition (which Vitest, running under plain Node,
// never sets). Stubbing it here is the standard way to unit-test a
// server-only module's pure helpers without a full Next.js render pipeline;
// sanitizeChatTurnResult and isGeminiBusyError touch no secrets/network, and
// every other function's real fetch() call is stubbed out below per test —
// only the GEMINI_API_KEY env var they read needs to actually be set.
vi.mock("server-only", () => ({}));

const {
  sanitizeChatTurnResult, isGeminiBusyError, GeminiHttpError, generateDailyNudge, generateMealFact,
  streamNutritionChatTurn, streamTranscribeVoiceNote, GEMINI_LOWER_TIER_NOTICE, formatGeminiModelCaption,
  CHAT_PERSONAS,
} = await import("@/lib/gemini");

// Builds a fake ReadableStream body mimicking Gemini's streamGenerateContent
// SSE format (one "data: {...}" line carrying the whole response text in a
// single chunk) — enough to drive streamNutritionChatTurn/
// streamTranscribeVoiceNote through to their final sanitized result.
// Delta-by-delta streaming granularity is unchanged by the model-tier
// feature under test here and already exercised by production usage.
function fakeSseBody(fullJsonText) {
  const sseLine = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: fullJsonText }] } }] })}\n`;
  const bytes = new TextEncoder().encode(sseLine);
  let sent = false;
  return {
    getReader: () => ({
      async read() {
        if (sent) return { done: true, value: undefined };
        sent = true;
        return { done: false, value: bytes };
      },
    }),
  };
}

// sanitizeChatTurnResult turns Gemini's raw parsed JSON (lib/gemini.js's
// buildResponseSchema: category "food"|"vitamin"|"chat") into the shape
// app/dashboard/chat/page.js relies on. It's the one piece of the chat-turn
// pipeline with no network/DOM dependency, so it's exported specifically to
// be unit-tested here — the rest of streamNutritionChatTurn (the actual
// Gemini HTTP call) has no test in this repo, same as before this feature.
describe("sanitizeChatTurnResult", () => {
  it("passes through a normal food result", () => {
    const result = sanitizeChatTurnResult({
      category: "food", meal: "Nasi goreng", calories: 400, protein_g: 12,
      iron_mg: 2, calcium_mg: 50, folate_mcg: 30, vitamin_d_mcg: 0, fiber_g: 3,
      water_ml: 0, dha_mg: 0, vitamin_k_mcg: 5, vitamins: [], reply: "Enak ya!",
    });
    expect(result.category).toBe("food");
    expect(result.meal).toBe("Nasi goreng");
    expect(result.calories).toBe(400);
    expect(result.vitamins).toEqual([]);
    expect(result.reply).toBe("Enak ya!");
  });

  it("downgrades food with an empty meal to chat (nothing sensible to save)", () => {
    const result = sanitizeChatTurnResult({ category: "food", meal: "", calories: 400, reply: "Hmm" });
    expect(result.category).toBe("chat");
    expect(result.meal).toBe("");
    expect(result.calories).toBe(0);
  });

  it("passes through a vitamin result with multiple items and extra_nutrients", () => {
    const result = sanitizeChatTurnResult({
      category: "vitamin",
      vitamins: [
        { name: "Folamil Genio", folate_mcg: 1000, iron_mg: 30, extra_nutrients: [{ label: "Zinc", unit: "mg", value: 15 }] },
        { name: "Cavit D3", calcium_mg: 500, vitamin_d_mcg: 3.3, extra_nutrients: [] },
      ],
      reply: "Ketemu 2 vitamin ya!",
    });
    expect(result.category).toBe("vitamin");
    expect(result.vitamins).toHaveLength(2);
    expect(result.vitamins[0]).toMatchObject({ name: "Folamil Genio", folate_mcg: 1000, iron_mg: 30 });
    expect(result.vitamins[0].extra_nutrients).toEqual([{ label: "Zinc", unit: "mg", value: 15 }]);
    expect(result.vitamins[1]).toMatchObject({ name: "Cavit D3", calcium_mg: 500 });
    // food-only fields stay at their default for a vitamin-category result
    expect(result.meal).toBe("");
    expect(result.calories).toBe(0);
  });

  it("drops a vitamin item with no name", () => {
    const result = sanitizeChatTurnResult({
      category: "vitamin",
      vitamins: [{ name: "", iron_mg: 5 }, { name: "Real One", iron_mg: 5 }],
      reply: "ok",
    });
    expect(result.vitamins).toHaveLength(1);
    expect(result.vitamins[0].name).toBe("Real One");
  });

  it("downgrades to chat when every vitamin item is invalid (empty array left)", () => {
    const result = sanitizeChatTurnResult({ category: "vitamin", vitamins: [{ name: "" }], reply: "ok" });
    expect(result.category).toBe("chat");
    expect(result.vitamins).toEqual([]);
  });

  it("truncates an oversized vitamins array to the 10-item cap", () => {
    const vitamins = Array.from({ length: 15 }, (_, i) => ({ name: `Item ${i}` }));
    const result = sanitizeChatTurnResult({ category: "vitamin", vitamins, reply: "ok" });
    expect(result.vitamins).toHaveLength(10);
  });

  it("truncates an oversized extra_nutrients array per item to the 20-entry cap", () => {
    const extra_nutrients = Array.from({ length: 25 }, (_, i) => ({ label: `N${i}`, unit: "mg", value: 1 }));
    const result = sanitizeChatTurnResult({ category: "vitamin", vitamins: [{ name: "X", extra_nutrients }], reply: "ok" });
    expect(result.vitamins[0].extra_nutrients).toHaveLength(20);
  });

  it("drops extra_nutrients entries with no label", () => {
    const result = sanitizeChatTurnResult({
      category: "vitamin",
      vitamins: [{ name: "X", extra_nutrients: [{ label: "", unit: "mg", value: 1 }, { label: "Zinc", unit: "mg", value: 1 }] }],
      reply: "ok",
    });
    expect(result.vitamins[0].extra_nutrients).toEqual([{ label: "Zinc", unit: "mg", value: 1 }]);
  });

  it("defaults an unknown or missing category to chat", () => {
    expect(sanitizeChatTurnResult({ category: "something-else", reply: "hi" }).category).toBe("chat");
    expect(sanitizeChatTurnResult({ reply: "hi" }).category).toBe("chat");
    expect(sanitizeChatTurnResult({}).category).toBe("chat");
  });

  it("caps reply at 800 characters in every category", () => {
    const longReply = "x".repeat(900);
    expect(sanitizeChatTurnResult({ category: "chat", reply: longReply }).reply).toHaveLength(800);
    expect(sanitizeChatTurnResult({ category: "food", meal: "M", reply: longReply }).reply).toHaveLength(800);
    expect(sanitizeChatTurnResult({ category: "vitamin", vitamins: [{ name: "X" }], reply: longReply }).reply).toHaveLength(800);
  });

  it("coerces non-numeric/negative nutrient values to 0 (toSafeNumber)", () => {
    const result = sanitizeChatTurnResult({ category: "food", meal: "M", calories: "not a number", protein_g: -5, reply: "ok" });
    expect(result.calories).toBe(0);
    expect(result.protein_g).toBe(0);
  });

  // LIMIT_ORDER (batas harian: sugar/sodium/cholesterol/saturated fat/
  // caffeine) rides the same ALL_TRACKED_NUTRIENTS iteration as every
  // existing floor-type field above -- one representative assertion here,
  // not a full re-test of every field.
  it("passes through the 5 LIMIT_ORDER fields on a food result", () => {
    const result = sanitizeChatTurnResult({
      category: "food", meal: "Kopi susu", sugar_g: 12, sodium_mg: 40,
      cholesterol_mg: 5, saturated_fat_g: 3, caffeine_mg: 80, vitamins: [], reply: "Enak!",
    });
    expect(result.sugar_g).toBe(12);
    expect(result.sodium_mg).toBe(40);
    expect(result.cholesterol_mg).toBe(5);
    expect(result.saturated_fat_g).toBe(3);
    expect(result.caffeine_mg).toBe(80);
  });

  // verdict/verdict_reason are food-category-only (see the SYSTEM_PROMPT's
  // VERDICT section) -- blanked out for every other category regardless of
  // what Gemini actually returned, same defensive rule as the nutrient fields.
  describe("verdict / verdict_reason (food-category-only)", () => {
    it("passes through a valid verdict + reason on a food result", () => {
      const result = sanitizeChatTurnResult({
        category: "food", meal: "Kopi hitam", verdict: "waspada",
        verdict_reason: "Boleh kok, tapi coba kurangi kopi lain hari ini ya.", reply: "ok",
      });
      expect(result.verdict).toBe("waspada");
      expect(result.verdict_reason).toBe("Boleh kok, tapi coba kurangi kopi lain hari ini ya.");
    });

    it("accepts all 3 known verdict values", () => {
      for (const v of ["aman", "waspada", "kurangi_dulu"]) {
        const result = sanitizeChatTurnResult({ category: "food", meal: "M", verdict: v, reply: "ok" });
        expect(result.verdict).toBe(v);
      }
    });

    it("downgrades an unrecognized verdict value to an empty string", () => {
      const result = sanitizeChatTurnResult({ category: "food", meal: "M", verdict: "sebaiknya_dihindari", reply: "ok" });
      expect(result.verdict).toBe("");
    });

    it("blanks verdict/verdict_reason for a vitamin-category result regardless of raw input", () => {
      const result = sanitizeChatTurnResult({
        category: "vitamin", vitamins: [{ name: "X" }], verdict: "kurangi_dulu",
        verdict_reason: "should be dropped", reply: "ok",
      });
      expect(result.verdict).toBe("");
      expect(result.verdict_reason).toBe("");
    });

    it("blanks verdict/verdict_reason for a chat-category result", () => {
      const result = sanitizeChatTurnResult({ category: "chat", verdict: "waspada", reply: "hi" });
      expect(result.verdict).toBe("");
      expect(result.verdict_reason).toBe("");
    });

    it("truncates verdict_reason at 400 characters", () => {
      const result = sanitizeChatTurnResult({ category: "food", meal: "M", verdict: "aman", verdict_reason: "x".repeat(500), reply: "ok" });
      expect(result.verdict_reason).toHaveLength(400);
    });
  });

  // Top-level extra_nutrients (meals gained its own column alongside
  // vitamins') -- same {label, unit, value} sanitizing as a vitamin item's
  // own extra_nutrients, just food-category-only at the top level.
  describe("top-level extra_nutrients (food-category-only)", () => {
    it("passes through extra_nutrients on a food result", () => {
      const result = sanitizeChatTurnResult({
        category: "food", meal: "Jus jeruk", extra_nutrients: [{ label: "Vitamin C", unit: "mg", value: 70 }], reply: "ok",
      });
      expect(result.extra_nutrients).toEqual([{ label: "Vitamin C", unit: "mg", value: 70 }]);
    });

    it("drops an entry with no label, same as a vitamin item's extra_nutrients", () => {
      const result = sanitizeChatTurnResult({
        category: "food", meal: "M",
        extra_nutrients: [{ label: "", unit: "mg", value: 1 }, { label: "Omega-3", unit: "mg", value: 200 }],
        reply: "ok",
      });
      expect(result.extra_nutrients).toEqual([{ label: "Omega-3", unit: "mg", value: 200 }]);
    });

    it("defaults to an empty array for vitamin/chat categories", () => {
      expect(sanitizeChatTurnResult({ category: "chat", reply: "hi" }).extra_nutrients).toEqual([]);
      expect(sanitizeChatTurnResult({ category: "vitamin", vitamins: [{ name: "X" }], reply: "ok" }).extra_nutrients).toEqual([]);
    });
  });
});

// isGeminiBusyError is what both app/api/nutrition-chat/route.js and
// app/api/journal/transcribe/route.js use to decide whether to show
// GEMINI_BUSY_MESSAGE ("lagi dibatasi kuotanya...") or their own generic
// failure copy — tested here directly since it's pure and exported.
describe("isGeminiBusyError", () => {
  it("is true for a 429 (rate limit / quota exceeded)", () => {
    expect(isGeminiBusyError(new GeminiHttpError(429, "quota exceeded"))).toBe(true);
  });

  it("is true for a 503 (Gemini overloaded)", () => {
    expect(isGeminiBusyError(new GeminiHttpError(503, "high demand"))).toBe(true);
  });

  it("is false for a non-busy GeminiHttpError status", () => {
    expect(isGeminiBusyError(new GeminiHttpError(500, "server error"))).toBe(false);
    expect(isGeminiBusyError(new GeminiHttpError(400, "bad request"))).toBe(false);
  });

  it("is false for an error that isn't a GeminiHttpError at all", () => {
    expect(isGeminiBusyError(new Error("some other failure"))).toBe(false);
    expect(isGeminiBusyError(null)).toBe(false);
  });
});

// generateDailyNudge is the simplest exported Gemini call site (non-streaming,
// one fetch + one retry loop) — used here purely as the vehicle for exercising
// fetchGeminiWithRetries's status-based retry policy, since that function
// itself isn't exported (same "export only what needs independent testing"
// convention as sanitizeChatTurnResult above).
describe("fetchGeminiWithRetries status policy (via generateDailyNudge)", () => {
  const nudgeSuccessBody = {
    candidates: [{ content: { parts: [{ text: JSON.stringify({ nudge: "Semangat ya!" }) }] } }],
  };

  it("does not retry a 429 (quota exceeded) — fails fast with a single fetch call", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(generateDailyNudge({})).rejects.toMatchObject({ status: 429 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("still retries a 503 (unaffected legacy behavior) and eventually succeeds", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, text: async () => "high demand" })
      .mockResolvedValueOnce({ ok: false, status: 503, text: async () => "high demand" })
      .mockResolvedValueOnce({ ok: true, json: async () => nudgeSuccessBody });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const nudge = await generateDailyNudge({});
      expect(nudge).toBe("Semangat ya!");
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// generateDailyNudge (low tier) exercises GEMINI_MODEL/GEMINI_FALLBACK_MODELS'
// model-fallback chain specifically — distinct from the retry-per-model
// policy above, this is "move to a *different* model" rather than "retry the
// same one". Falls back on ANY GeminiHttpError status now (not just 429) —
// broadened after gemini-2.5-pro started 404ing in production with no code
// change on this end (Google retiring/renaming a model), per tryModelChain's
// own comment in lib/gemini.js.
describe("low-tier model fallback chain (GEMINI_MODEL / GEMINI_FALLBACK_MODELS, via generateDailyNudge)", () => {
  const nudgeBody = (text) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ nudge: text }) }] } }] });

  it("falls back to the next low-tier model on a 429, and succeeds there", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    process.env.GEMINI_FALLBACK_MODELS = "low-model-b";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-b")
        ? { ok: true, json: async () => nudgeBody("Semangat dari model cadangan!") }
        : { ok: false, status: 429, text: async () => "quota exceeded" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const nudge = await generateDailyNudge({});
      expect(nudge).toBe("Semangat dari model cadangan!");
      expect(fetchMock).toHaveBeenCalledTimes(2); // low-model-a (429), low-model-b (success)
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it("falls back to the next low-tier model on a 404 (model retired/unavailable — the reported production bug)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    process.env.GEMINI_FALLBACK_MODELS = "low-model-b";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-b")
        ? { ok: true, json: async () => nudgeBody("Semangat dari model cadangan!") }
        : { ok: false, status: 404, text: async () => "model no longer available" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const nudge = await generateDailyNudge({});
      expect(nudge).toBe("Semangat dari model cadangan!");
      expect(fetchMock).toHaveBeenCalledTimes(2); // low-model-a (404, no retry — not in RETRYABLE_STATUS), low-model-b (success)
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it("falls back to the next low-tier model even on an already-retry-exhausted 5xx (broadened trigger)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    process.env.GEMINI_FALLBACK_MODELS = "low-model-b";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-b")
        ? { ok: true, json: async () => nudgeBody("Semangat dari model cadangan!") }
        : { ok: false, status: 503, text: async () => "high demand" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const nudge = await generateDailyNudge({});
      expect(nudge).toBe("Semangat dari model cadangan!");
      // low-model-a's own retry policy (503 is retryable) accounts for 3 calls, THEN low-model-b (success) — 4 total
      expect(fetchMock).toHaveBeenCalledTimes(4);
      for (const [url] of fetchMock.mock.calls.slice(0, 3)) expect(url).toContain("low-model-a");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it("exhausts the whole low-tier chain when every model fails, regardless of status, propagating the last model's error", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    process.env.GEMINI_FALLBACK_MODELS = "low-model-b,low-model-c";
    // Mixed statuses on purpose — proves the chain doesn't special-case 429
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-a") ? { ok: false, status: 404, text: async () => "not found" }
      : url.includes("low-model-b") ? { ok: false, status: 429, text: async () => "quota exceeded" }
      : { ok: false, status: 403, text: async () => "forbidden" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(generateDailyNudge({})).rejects.toMatchObject({ status: 403 }); // low-model-c's, the last one tried
      expect(fetchMock).toHaveBeenCalledTimes(3); // one per model in the chain, no retries (none of these statuses are retryable)
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it("does not attempt any fallback on a raw network exception (not an HTTP response at all)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    process.env.GEMINI_FALLBACK_MODELS = "low-model-b";
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(generateDailyNudge({})).rejects.toThrow("fetch failed");
      expect(fetchMock).toHaveBeenCalledTimes(1); // not a GeminiHttpError at all — tryModelChain never tries low-model-b
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });
});

// generateMealFact is called once per distinct trimester BUCKET by
// app/api/cron/reminders/route.js's lunch slot (not once per user) — these
// assert the request body actually carries the bucket's trimester context
// and its 7-day avoid-list, the two behavioral changes from the "shared,
// non-repeating lunch fun fact" improvement.
describe("generateMealFact (bucketed lunch fun fact)", () => {
  const factBody = (fact) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ fact }) }] } }] });

  it("includes the bucket's trimester context and no avoid-list block when there's no history yet", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => factBody("Folat penting banget di trimester 2.") });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const fact = await generateMealFact({ trimester: "t2", avoidFacts: [] });
      expect(fact).toBe("Folat penting banget di trimester 2.");
      const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      const contextText = requestBody.contents[0].parts[0].text;
      expect(contextText).toContain("trimester 2");
      expect(contextText).not.toContain("SUDAH dipakai"); // no avoid-list block when avoidFacts is empty
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
    }
  });

  it("falls back to the generic 'trimester unknown' context for the unknown bucket", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => factBody("Cairan yang cukup penting selama hamil.") });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await generateMealFact({ trimester: null, avoidFacts: [] });
      const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(requestBody.contents[0].parts[0].text).toContain("belum diketahui");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
    }
  });

  it("includes every avoid-listed fact and a don't-repeat instruction when the bucket has recent history", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => factBody("Zat besi juga penting trimester ini.") });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await generateMealFact({ trimester: "t2", avoidFacts: ["Folat penting banget di trimester 2.", "Kalsium jaga tulang bayi."] });
      const contextText = JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts[0].text;
      expect(contextText).toContain("SUDAH dipakai");
      expect(contextText).toContain("Folat penting banget di trimester 2.");
      expect(contextText).toContain("Kalsium jaga tulang bayi.");
      expect(contextText).toContain("JANGAN ulangi");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_MODEL;
    }
  });
});

// Chat tier (streamNutritionChatTurn, streamTranscribeVoiceNote) + the
// cross-tier last-resort drop to the low tier. Uses fakeSseBody since both
// functions read a streaming SSE body, unlike generateDailyNudge above.
describe("chat tier + cross-tier fallback (streamNutritionChatTurn, streamTranscribeVoiceNote)", () => {
  it("uses the chat tier directly when it succeeds — no cross-tier fallback, caption shows the chat-tier model", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const safe = await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      expect(safe.reply).toBe(`Halo!\n\n${formatGeminiModelCaption("chat-model-a")}`);
      expect(safe.reply).not.toContain(GEMINI_LOWER_TIER_NOTICE);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  });

  it("falls through to the low tier when the whole chat tier 429s, appending the notice + model caption to reply (streamNutritionChatTurn)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    process.env.GEMINI_CHAT_FALLBACK_MODELS = "chat-model-b";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-a")
        ? { ok: true, body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo dari model cadangan!" })) }
        : { ok: false, status: 429, text: async () => "quota exceeded" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    const deltas = [];
    try {
      const safe = await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, (d) => deltas.push(d));
      expect(safe.reply).toBe(
        `Halo dari model cadangan!\n\n${GEMINI_LOWER_TIER_NOTICE}\n\n${formatGeminiModelCaption("low-model-a")}`
      );
      expect(deltas.join("")).toBe(safe.reply); // onDelta's final "tail" flush covers the notice + caption too
      expect(fetchMock).toHaveBeenCalledTimes(3); // chat-model-a (429), chat-model-b (429), low-model-a (success)
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_CHAT_FALLBACK_MODELS;
      delete process.env.GEMINI_MODEL;
    }
  });

  it("falls through to the low tier when the whole chat tier 429s, appending the notice + model caption to tidiedNote, not transcript (streamTranscribeVoiceNote)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    process.env.GEMINI_CHAT_FALLBACK_MODELS = "chat-model-b";
    process.env.GEMINI_MODEL = "low-model-a";
    const successBody = JSON.stringify({ transcript: "halo ini transkrip", tidied_note: "Halo, ini catatan rapinya." });
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-a")
        ? { ok: true, body: fakeSseBody(successBody) }
        : { ok: false, status: 429, text: async () => "quota exceeded" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const safe = await streamTranscribeVoiceNote({ base64: "AAAA", mimeType: "audio/webm" }, () => {});
      expect(safe.transcript).toBe("halo ini transkrip"); // verbatim — no notice/caption appended here
      expect(safe.tidiedNote).toBe(
        `Halo, ini catatan rapinya.\n\n${GEMINI_LOWER_TIER_NOTICE}\n\n${formatGeminiModelCaption("low-model-a")}`
      );
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_CHAT_FALLBACK_MODELS;
      delete process.env.GEMINI_MODEL;
    }
  });

  it("falls back within the chat tier on a 404 (model retired/unavailable) — the exact reported production bug", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a"; // stands in for the real gemini-2.5-pro
    process.env.GEMINI_CHAT_FALLBACK_MODELS = "chat-model-b"; // stands in for e.g. gemini-3.1-pro-preview
    const fetchMock = vi.fn(async (url) => (
      url.includes("chat-model-b")
        ? { ok: true, body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })) }
        : {
            ok: false,
            status: 404,
            text: async () => JSON.stringify({
              error: { code: 404, status: "NOT_FOUND", message: "This model models/chat-model-a is no longer available to new users." },
            }),
          }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const safe = await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      // Stays entirely within the chat tier — no cross-tier notice, caption names chat-model-b
      expect(safe.reply).toBe(`Halo!\n\n${formatGeminiModelCaption("chat-model-b")}`);
      expect(safe.reply).not.toContain(GEMINI_LOWER_TIER_NOTICE);
      expect(fetchMock).toHaveBeenCalledTimes(2); // chat-model-a (404, no retry), chat-model-b (success)
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_CHAT_FALLBACK_MODELS;
    }
  });

  it("falls through to the low tier even on a non-429 status once the whole chat tier is exhausted (broadened trigger)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a"; // no chat-tier fallback configured
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-a")
        ? { ok: true, body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo dari model cadangan!" })) }
        : { ok: false, status: 500, text: async () => "server error" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const safe = await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      expect(safe.reply).toBe(
        `Halo dari model cadangan!\n\n${GEMINI_LOWER_TIER_NOTICE}\n\n${formatGeminiModelCaption("low-model-a")}`
      );
      // chat-model-a's own retry policy (500 is retryable) accounts for 3 calls, THEN low-model-a (success) — 4 total
      expect(fetchMock).toHaveBeenCalledTimes(4);
      for (const [url] of fetchMock.mock.calls.slice(0, 3)) expect(url).toContain("chat-model-a");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_MODEL;
    }
  });

  it("does not attempt any fallback (same-tier or cross-tier) on a raw network exception", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {}))
        .rejects.toThrow("fetch failed");
      expect(fetchMock).toHaveBeenCalledTimes(1); // not a GeminiHttpError — never reaches low-model-a
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_MODEL;
    }
  });
});

// buildResponseSchema/buildDailyContextHint aren't exported (same "export
// only what needs independent testing" convention as the rest of this file)
// -- inspected here via the actual request body streamNutritionChatTurn sends
// to Gemini, which is exactly what production behavior depends on anyway.
describe("response schema shape + daily-limit context (via streamNutritionChatTurn's request body)", () => {
  it("keeps 'reply' as the schema's last property (streaming's extractPartialStringValue relies on this)", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      const keys = Object.keys(requestBody.generationConfig.responseSchema.properties);
      expect(keys[keys.length - 1]).toBe("reply");
      // The new fields actually made it into the schema, not just NUTRIENT_ORDER's original 10
      expect(keys).toEqual(expect.arrayContaining([
        "sugar_g", "sodium_mg", "cholesterol_mg", "saturated_fat_g", "caffeine_mg",
        "extra_nutrients", "verdict", "verdict_reason",
      ]));
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  });

  it("prepends a bracketed daily-context hint to the message when dailyLimitTotals has a nonzero value", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn(
        { message: "kopi hitam", image: null, history: [], dailyLimitTotals: { sugar_g: 12, sodium_mg: 900 } },
        () => {}
      );
      const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      const lastTurnText = requestBody.contents.at(-1).parts[0].text;
      expect(lastTurnText).toContain("[Konteks asupan hari ini");
      expect(lastTurnText).toContain("Gula 12g dari batas");
      expect(lastTurnText).toContain("kopi hitam"); // the actual user message still follows the hint
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  });

  it("omits the hint entirely when dailyLimitTotals is absent or all-zero", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    // A fresh fakeSseBody() per call -- mockResolvedValue would hand back the
    // exact same (already-drained-after-one-read) body object on the second
    // call otherwise.
    const fetchMock = vi.fn(async () => ({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message: "kopi hitam", image: null, history: [] }, () => {});
      let requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(requestBody.contents.at(-1).parts[0].text).toBe("kopi hitam");

      fetchMock.mockClear();
      await streamNutritionChatTurn(
        { message: "kopi hitam", image: null, history: [], dailyLimitTotals: { sugar_g: 0, sodium_mg: 0 } },
        () => {}
      );
      requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(requestBody.contents.at(-1).parts[0].text).toBe("kopi hitam");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  });
});

// SYSTEM_PROMPT itself isn't exported (it's a static string, not a function to
// unit-test in isolation) -- these assert on what actually reaches Gemini via
// streamNutritionChatTurn's request body, same "observe the request, not the
// private constant" approach as the response-schema-shape tests above. Each
// assertion pins down one specific wording fix from the "make the chat more
// flexible" improvement, so a future edit that accidentally narrows the
// instructions back down fails loudly here instead of silently regressing.
describe("SYSTEM_PROMPT content (via streamNutritionChatTurn's request body)", () => {
  async function getSystemPromptText() {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      return requestBody.systemInstruction.parts[0].text;
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  }

  it("instructs exhaustive extra_nutrients extraction (not just the micronutrient examples) for both food and vitamin categories", async () => {
    const prompt = await getSystemPromptText();
    // Common macros that used to fall through the cracks (see the canned-milk
    // repro in docs/improver/gemini-chat-flexible-assessment.md) are now named
    // explicitly, not left implicit behind "Omega-3, Zinc, Vitamin B6, dll".
    expect(prompt).toContain("Karbohidrat");
    expect(prompt).toContain("Laktosa");
    // The "don't cherry-pick" instruction, present once per category branch.
    expect(prompt.match(/jangan pilih-pilih/g)).toHaveLength(2);
    // The explicit "never rationalize a missing value" rule.
    expect(prompt).toContain("JANGAN PERNAH bilang itu di luar cakupan/tidak didukung Bloom");
  });

  it("allows any topic in category=\"chat\", not just pregnancy/nutrition", async () => {
    const prompt = await getSystemPromptText();
    expect(prompt).toContain("APA PUN yang bukan cerita/foto soal makanan/minuman/vitamin/suplemen");
    expect(prompt).toContain("JANGAN menolak atau");
    expect(prompt).toContain("mengalihkan pembicaraan hanya karena topiknya di luar kehamilan/gizi");
  });
});

// Per-user nutrient goal direction (lib/nutrition.js's resolveEffectiveGoals)
// — a user can flip any nutrient's min/max direction, so the prompt's
// "target minimum" vs "batas maksimum harian" field lists (and the VERDICT
// section's prose naming which nutrients are limits) must follow THIS
// user's effectiveGoals, not the fixed NUTRIENT_ORDER/LIMIT_ORDER split.
describe("effectiveGoals-aware prompt + daily-context hint", () => {
  async function runTurn({ effectiveGoals, dailyLimitTotals, message = "hi" } = {}) {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message, image: null, history: [], dailyLimitTotals, effectiveGoals }, () => {});
      const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      return {
        systemPrompt: requestBody.systemInstruction.parts[0].text,
        lastTurnText: requestBody.contents.at(-1).parts[0].text,
      };
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  }

  it("moves a flipped-to-max fixed nutrient out of the 'target minimum' list and into 'batas maksimum harian'", async () => {
    // Built via the real resolveEffectiveGoals (not a hand-rolled partial
    // object) so every ALL_TRACKED_NUTRIENTS key is present, same as the
    // one real caller (app/api/nutrition-chat/route.js) always provides --
    // only protein_g's direction is overridden here.
    const effectiveGoals = resolveEffectiveGoals(
      [{ nutrient_key: "protein_g", label: "Protein", unit: "g", goal_type: "max", target_value: 60 }],
      "t2"
    );
    const { systemPrompt } = await runTurn({ effectiveGoals });
    // The whole prompt is built from ALL_TRACKED_NUTRIENTS + effectiveGoals
    // (missing keys default to goalType !== "max" i.e. min, per
    // buildMinMaxListsForPrompt), so protein_g (flipped here) must appear in
    // the max-type clause, not the min-type one.
    const minClauseMatch = systemPrompt.match(/target minimum" berikut[^:]*:\s*([^.]*)\./);
    const maxClauseMatch = systemPrompt.match(/batas maksimum harian" berikut[^:]*:\s*([\s\S]*?)\. Kalau fotonya/);
    expect(maxClauseMatch[1]).toContain('protein_g (g, "Protein")');
    expect(minClauseMatch[1]).not.toContain('protein_g (g, "Protein")');
  });

  it("uses the user's own target value (not the hardcoded default) in the VERDICT daily-context hint", async () => {
    // sodium_mg customized lower (1500) than the app's own default (2300)
    const effectiveGoals = resolveEffectiveGoals(
      [{ nutrient_key: "sodium_mg", label: "Natrium", unit: "mg", goal_type: "max", target_value: 1500 }],
      "t2"
    );
    const { lastTurnText } = await runTurn({
      effectiveGoals,
      dailyLimitTotals: { sodium_mg: 900 },
      message: "kopi hitam",
    });
    expect(lastTurnText).toContain("Natrium 900mg dari batas 1500mg");
    expect(lastTurnText).toContain("kopi hitam");
  });

  it("excludes a custom (non-fixed) nutrient goal from the prompt's fixed min/max lists", async () => {
    // nutrient_key ("laktosa_intoleransi") is the discriminating check, not
    // the label ("Laktosa") -- that word already appears generically as an
    // example in the exhaustive-extraction instructions regardless of any
    // configured goal, so it can't tell "included" from "not included".
    const effectiveGoals = resolveEffectiveGoals(
      [{ nutrient_key: "laktosa_intoleransi", label: "Laktosa", unit: "g", goal_type: "max", target_value: 5 }],
      "t2"
    );
    // Custom goals are deliberately NOT wired into Gemini's verdict reasoning
    // (see the improvement plan's Out of scope section) -- only the 15
    // fixed ALL_TRACKED_NUTRIENTS keys ever appear in these prompt clauses,
    // regardless of what custom goals a user has configured.
    const { systemPrompt } = await runTurn({ effectiveGoals });
    expect(systemPrompt).not.toContain("laktosa_intoleransi");
    // The fixed max-type defaults are still there, untouched by the unrelated custom entry.
    expect(systemPrompt).toContain('sodium_mg (mg, "Natrium")');
  });

  it("falls back to today's fixed NUTRIENT_ORDER/LIMIT_ORDER split when effectiveGoals is omitted", async () => {
    const { systemPrompt } = await runTurn({});
    // Labels come straight from LIMIT_META (Title Case, e.g. "Gula"/"Natrium")
    // same as every other per-user-aware render of these labels elsewhere in
    // this codebase (Dashboard, etc.) -- not the original hand-written
    // lowercase prose, which only existed because this clause used to be a
    // literal hardcoded sentence rather than derived from label metadata.
    expect(systemPrompt).toContain("asupan Gula/Natrium/Kolesterol/Lemak jenuh/Kafein yang SUDAH");
    expect(systemPrompt).toContain('sodium_mg (mg, "Natrium")');
  });
});

// GEMINI_API_KEY_FALLBACKS — a second fallback dimension nested INSIDE the
// per-model attempt (key-inner, per the design choice in
// docs/improver/gemini-api-key-fallback-improvement-plan.md): every API key
// is tried for a given model before moving to the next model, and the key
// index resets to the first key for each new model. Not tier-specific (one
// shared key chain), so generateDailyNudge (low tier, simplest vehicle) is
// used for most of these; one test confirms it also works inside the chat
// tier + cross-tier drop.
describe("API key fallback (GEMINI_API_KEY / GEMINI_API_KEY_FALLBACKS)", () => {
  const nudgeBody = (text) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ nudge: text }) }] } }] });

  it("falls back to the next API key on the same model, and succeeds there", async () => {
    process.env.GEMINI_API_KEY = "key-a";
    process.env.GEMINI_API_KEY_FALLBACKS = "key-b";
    process.env.GEMINI_MODEL = "model-a";
    const fetchMock = vi.fn(async (url) => (
      url.includes("key=key-b")
        ? { ok: true, json: async () => nudgeBody("Semangat dari key cadangan!") }
        : { ok: false, status: 403, text: async () => "forbidden" }
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const nudge = await generateDailyNudge({});
      expect(nudge).toBe("Semangat dari key cadangan!");
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[0][0]).toContain("key=key-a");
      expect(fetchMock.mock.calls[1][0]).toContain("key=key-b");
      for (const [url] of fetchMock.mock.calls) expect(url).toContain("model-a"); // same model both times
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_API_KEY_FALLBACKS;
      delete process.env.GEMINI_MODEL;
    }
  });

  it("tries every API key for a model before moving to the next model, resetting to the first key each time (key-inner nesting)", async () => {
    process.env.GEMINI_API_KEY = "key-a";
    process.env.GEMINI_API_KEY_FALLBACKS = "key-b";
    process.env.GEMINI_MODEL = "model-a";
    process.env.GEMINI_FALLBACK_MODELS = "model-b";
    const fetchMock = vi.fn(async (url) => (
      url.includes("model-b")
        ? { ok: true, json: async () => nudgeBody("Semangat dari model+key cadangan!") }
        : { ok: false, status: 429, text: async () => "quota exceeded" } // model-a fails under every key
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const nudge = await generateDailyNudge({});
      expect(nudge).toBe("Semangat dari model+key cadangan!");
      expect(fetchMock).toHaveBeenCalledTimes(3);
      const urls = fetchMock.mock.calls.map(([url]) => url);
      expect(urls[0]).toEqual(expect.stringContaining("model-a"));
      expect(urls[0]).toEqual(expect.stringContaining("key=key-a"));
      expect(urls[1]).toEqual(expect.stringContaining("model-a"));
      expect(urls[1]).toEqual(expect.stringContaining("key=key-b"));
      expect(urls[2]).toEqual(expect.stringContaining("model-b"));
      expect(urls[2]).toEqual(expect.stringContaining("key=key-a")); // resets to the first key for the new model
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_API_KEY_FALLBACKS;
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it("composes with the chat tier + cross-tier drop", async () => {
    process.env.GEMINI_API_KEY = "key-a";
    process.env.GEMINI_API_KEY_FALLBACKS = "key-b";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a"; // no chat-tier fallback configured
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-a")
        ? { ok: true, body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo dari model+key cadangan!" })) }
        : { ok: false, status: 429, text: async () => "quota exceeded" } // chat-model-a fails under every key (non-retryable status, so 1 fetch call each)
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const safe = await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      expect(safe.reply).toBe(
        `Halo dari model+key cadangan!\n\n${GEMINI_LOWER_TIER_NOTICE}\n\n${formatGeminiModelCaption("low-model-a")}`
      );
      // chat-model-a x2 keys (both fail), then low-model-a succeeds on the first key — 3 total
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[2][0]).toContain("key=key-a");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_API_KEY_FALLBACKS;
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_MODEL;
    }
  });

  it("does not attempt any key or model fallback on a raw network exception", async () => {
    process.env.GEMINI_API_KEY = "key-a";
    process.env.GEMINI_API_KEY_FALLBACKS = "key-b";
    process.env.GEMINI_MODEL = "model-a";
    process.env.GEMINI_FALLBACK_MODELS = "model-b";
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(generateDailyNudge({})).rejects.toThrow("fetch failed");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_API_KEY_FALLBACKS;
      delete process.env.GEMINI_MODEL;
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it("throws the \"belum diisi\" error immediately when no API key is configured at all, without calling fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const hadKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_FALLBACKS;
    try {
      await expect(generateDailyNudge({})).rejects.toThrow(/GEMINI_API_KEY belum diisi/);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      if (hadKey !== undefined) process.env.GEMINI_API_KEY = hadKey; // restore for every later test in this file
    }
  });
});

// GEMINI_CHAT_API_KEY: an optional, tier-specific key chain for the chat
// tier only (streamNutritionChatTurn/streamTranscribeVoiceNote) -- separate
// from GEMINI_API_KEY, which the low tier (cron: generateDailyNudge/
// generateMealFact) always uses regardless. Entirely opt-in: unset, nothing
// changes from the untiered behavior above (see the first test here, which
// doubles as the backward-compat guard).
describe("GEMINI_CHAT_API_KEY (tier-specific chat key, opt-in)", () => {
  it("falls back to GEMINI_API_KEY for the chat tier when GEMINI_CHAT_API_KEY isn't set", async () => {
    process.env.GEMINI_API_KEY = "shared-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      expect(fetchMock.mock.calls[0][0]).toContain("key=shared-key");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_MODEL;
    }
  });

  it("uses GEMINI_CHAT_API_KEY for the chat tier when it's set, not GEMINI_API_KEY", async () => {
    process.env.GEMINI_API_KEY = "utility-key";
    process.env.GEMINI_CHAT_API_KEY = "chat-only-key";
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo!" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      expect(fetchMock.mock.calls[0][0]).toContain("key=chat-only-key");
      expect(fetchMock.mock.calls[0][0]).not.toContain("key=utility-key");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_API_KEY;
      delete process.env.GEMINI_CHAT_MODEL;
    }
  });

  it("never lets the low tier (cron) pick up GEMINI_CHAT_API_KEY, even when it's set", async () => {
    process.env.GEMINI_API_KEY = "utility-key";
    process.env.GEMINI_CHAT_API_KEY = "chat-only-key";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ nudge: "Semangat!" }) }] } }] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await generateDailyNudge({});
      expect(fetchMock.mock.calls[0][0]).toContain("key=utility-key");
      expect(fetchMock.mock.calls[0][0]).not.toContain("key=chat-only-key");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_API_KEY;
      delete process.env.GEMINI_MODEL;
    }
  });

  it("uses GEMINI_API_KEY (not the chat-only key) on the last-resort drop from chat tier to low tier", async () => {
    process.env.GEMINI_API_KEY = "utility-key";
    process.env.GEMINI_CHAT_API_KEY = "chat-only-key"; // exhausted below -- must not leak into the low-tier fallback attempt
    process.env.GEMINI_CHAT_MODEL = "chat-model-a";
    process.env.GEMINI_MODEL = "low-model-a";
    const fetchMock = vi.fn(async (url) => (
      url.includes("low-model-a")
        ? { ok: true, body: fakeSseBody(JSON.stringify({ category: "chat", reply: "Halo dari model cadangan!" })) }
        : { ok: false, status: 429, text: async () => "quota exceeded" } // chat-model-a fails
    ));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await streamNutritionChatTurn({ message: "hi", image: null, history: [] }, () => {});
      expect(fetchMock).toHaveBeenCalledTimes(2); // chat-model-a (fails), then low-model-a (succeeds)
      expect(fetchMock.mock.calls[0][0]).toContain("key=chat-only-key");
      expect(fetchMock.mock.calls[1][0]).toContain("key=utility-key");
      expect(fetchMock.mock.calls[1][0]).not.toContain("key=chat-only-key");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_CHAT_API_KEY;
      delete process.env.GEMINI_CHAT_MODEL;
      delete process.env.GEMINI_MODEL;
    }
  });
});

// ---------------- family modes: prompts per persona ----------------
// The prenatal prompts must stay byte-for-byte what they were before family
// groups existed. These SHA-256 fingerprints were captured from the
// pre-change code (system instruction + user-part text of each request).
describe("prompts per nutrition mode / persona", async () => {
  const { createHash } = await import("node:crypto");
  const sha = (body) => createHash("sha256")
    .update(body.systemInstruction.parts[0].text + "||" + JSON.stringify(body.contents.map((c) => c.parts.map((p) => p.text || ""))))
    .digest("hex");

  function captureFetch() {
    const bodies = [];
    const json = JSON.stringify({ category: "chat", reply: "x", transcript: "a", tidied_note: "b", nudge: "x", fact: "y" });
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      bodies.push(JSON.parse(init.body));
      return url.includes(":generateContent?")
        ? { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: json }] } }] }) }
        : { ok: true, body: fakeSseBody(json) };
    }));
    return bodies;
  }

  it("prenatal chat, transcription, nudge and fun-fact prompts are unchanged (regression)", async () => {
    process.env.GEMINI_API_KEY = "k";
    const bodies = captureFetch();
    try {
      await streamNutritionChatTurn({ message: "hi", image: null, history: [], effectiveGoals: resolveEffectiveGoals([], "t2") }, () => {});
      await streamNutritionChatTurn({ message: "hi", image: null, history: [], persona: "prenatal" }, () => {});
      await streamTranscribeVoiceNote({ base64: "AA==", mimeType: "audio/webm" }, () => {});
      await generateDailyNudge({ trimester: "t2", weeks: 20 });
      await generateMealFact({ trimester: "t2", avoidFacts: [] });
      expect(bodies.map(sha)).toEqual([
        "088431d4c6a05f16b3ab576f5c7a42e08ca8bbf92fd72263a31a73cf060e9d22",
        "088431d4c6a05f16b3ab576f5c7a42e08ca8bbf92fd72263a31a73cf060e9d22",
        "feb826ae5ccd90d9d94eb39fd0cdbce0c84230361c7a573896344abeccc5b84d",
        "922661e5e40227a76b4d07ff09801ea747922d28b1e917cf6539cd9eb3bf1422",
        "495dee434786bbbc155160a41ff276b96689e9ce7a430ebca5a282f648a17756",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("non-prenatal personas never mention pregnancy in the chat prompt", async () => {
    process.env.GEMINI_API_KEY = "k";
    const bodies = captureFetch();
    try {
      for (const persona of ["lactation", "regular_adult", "regular_child"]) {
        await streamNutritionChatTurn({ message: "hi", image: null, history: [], persona }, () => {});
      }
      const prompts = bodies.map((b) => b.systemInstruction.parts[0].text);
      prompts.forEach((t) => expect(t).not.toMatch(/hamil|kehamilan/i));
      expect(prompts[0]).toContain("ibu menyusui");
      expect(prompts[1]).toContain("orang dewasa");
      expect(prompts[2]).toContain("anak dan remaja");
      expect(prompts[2]).toContain("orang tua");
      expect(Object.keys(CHAT_PERSONAS)).toEqual(["prenatal", "lactation", "regular_adult", "regular_child"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("transcription says 'jurnal pribadi' outside prenatal mode", async () => {
    process.env.GEMINI_API_KEY = "k";
    const bodies = captureFetch();
    try {
      await streamTranscribeVoiceNote({ base64: "AA==", mimeType: "audio/webm", mode: "regular" }, () => {});
      const t = bodies[0].systemInstruction.parts[0].text;
      expect(t).toContain("untuk jurnal pribadi.");
      expect(t).not.toContain("kehamilan");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("cron nudge / fun fact per mode", () => {
  it("regular and lactation use their own prompts; kids get a child context line", async () => {
    process.env.GEMINI_API_KEY = "k";
    const bodies = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ nudge: "x", fact: "y" }) }] } }] }) };
    }));
    try {
      await generateDailyNudge({ mode: "regular", isChild: true });
      await generateDailyNudge({ mode: "lactation" });
      await generateMealFact({ mode: "regular", avoidFacts: ["A"] });
      const [kidNudge, lactNudge, regFact] = bodies;
      expect(kidNudge.systemInstruction.parts[0].text).toContain("pelacak gizi keluarga");
      expect(kidNudge.systemInstruction.parts[0].text).not.toContain("ibu hamil");
      expect(kidNudge.contents[0].parts[0].text).toContain("anak/remaja");
      expect(lactNudge.systemInstruction.parts[0].text).toContain("menyusui");
      expect(regFact.systemInstruction.parts[0].text).toContain("Isi");
      expect(regFact.contents[0].parts[0].text).toContain('"A"');
      expect(regFact.contents[0].parts[0].text).not.toContain("trimester");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
