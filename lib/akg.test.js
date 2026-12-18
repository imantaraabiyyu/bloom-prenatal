import { describe, it, expect } from "vitest";
import {
  ageInYears, monthsBetween, akgRowFor, akgDefaults, limitDefaults, dhaDefault, nutritionContextFor,
} from "@/lib/akg";

describe("ageInYears / monthsBetween", () => {
  it("counts whole years, turning over on the birthday itself", () => {
    expect(ageInYears("1995-08-20", "2026-08-19")).toBe(30);
    expect(ageInYears("1995-08-20", "2026-08-20")).toBe(31);
    expect(ageInYears(null, "2026-08-20")).toBe(null);
    expect(ageInYears("2030-01-01", "2026-01-01")).toBe(null);
  });

  it("counts whole months", () => {
    expect(monthsBetween("2026-06-15", "2026-12-14")).toBe(5);
    expect(monthsBetween("2026-06-15", "2026-12-15")).toBe(6);
    expect(monthsBetween(null, "2026-12-15")).toBe(null);
  });
});

describe("akgRowFor — Permenkes 28/2019 cells", () => {
  it("adult male 19–29: 2650 kkal, 65 g protein, 9 mg iron", () => {
    const r = akgRowFor({ ageYears: 25, sex: "male" });
    expect([r.calories, r.protein_g, r.iron_mg, r.vitamin_k_mcg]).toEqual([2650, 65, 9, 65]);
  });

  it("adult female 30–49: 2150 kkal, 18 mg iron, 1000 mg calcium", () => {
    const r = akgRowFor({ ageYears: 31, sex: "female" });
    expect([r.calories, r.iron_mg, r.calcium_mg, r.water_ml]).toEqual([2150, 18, 1000, 2350]);
  });

  it("children 7–9 aren't split by sex", () => {
    expect(akgRowFor({ ageYears: 7, sex: "male" })).toEqual(akgRowFor({ ageYears: 9, sex: "female" }));
    expect(akgRowFor({ ageYears: 7 }).calories).toBe(1650);
  });

  it("kid ages 12 and 15 pick the right sex-specific rows", () => {
    expect(akgRowFor({ ageYears: 12, sex: "male" }).calories).toBe(2000);
    expect(akgRowFor({ ageYears: 15, sex: "female" }).iron_mg).toBe(15);
    expect(akgRowFor({ ageYears: 13, sex: "male" }).protein_g).toBe(70);
  });

  it("80+ uses the last row", () => {
    expect(akgRowFor({ ageYears: 90, sex: "male" }).calories).toBe(1600);
  });

  it("falls back by role when birth date / sex are missing", () => {
    expect(akgRowFor({ role: "dad" }).calories).toBe(2550); // male 30–49
    expect(akgRowFor({ role: "mom" }).calories).toBe(2150); // female 30–49
    expect(akgRowFor({ role: "kid" }).calories).toBe(1900); // female 10–12
  });
});

describe("akgDefaults", () => {
  it("adds the breastfeeding first-6-months row to mom's own row", () => {
    const d = akgDefaults({ ageYears: 30, sex: "female", mode: "lactation", lactationMonths: 2 });
    expect(d.calories).toBe(2150 + 330);
    expect(d.protein_g).toBe(60 + 20);
    expect(d.water_ml).toBe(2350 + 800);
    expect(d.calcium_mg).toBe(1000 + 200);
    expect(d.folate_mcg).toBe(400 + 100);
    expect(d.iron_mg).toBe(18);
    expect(d.dha_mg).toBe(200);
    expect(d.caffeine_mg).toBe(200);
  });

  it("uses the second-6-months row from month 6 on", () => {
    const d = akgDefaults({ ageYears: 30, sex: "female", mode: "lactation", lactationMonths: 7 });
    expect(d.calories).toBe(2150 + 400);
    expect(d.protein_g).toBe(60 + 15);
  });

  it("regular mode has a target for every tracked nutrient", () => {
    const d = akgDefaults({ ageYears: 31, sex: "male" });
    for (const k of ["calories", "protein_g", "iron_mg", "calcium_mg", "folate_mcg", "vitamin_d_mcg", "fiber_g", "water_ml", "dha_mg", "vitamin_k_mcg",
      "sugar_g", "sodium_mg", "cholesterol_mg", "saturated_fat_g", "caffeine_mg"]) {
      expect(d[k], k).toBeGreaterThan(0);
    }
    expect(d.sugar_g).toBe(50);
    expect(d.sodium_mg).toBe(2000);
    expect(d.caffeine_mg).toBe(400);
    expect(d.saturated_fat_g).toBe(Math.round(2550 * 0.1 / 9));
  });
});

describe("limitDefaults / dhaDefault for kids", () => {
  it("uses lower sugar, sodium and caffeine for children", () => {
    const l = limitDefaults(8, 1650, "regular");
    expect(l.sugar_g).toBe(25);
    expect(l.sodium_mg).toBe(1500);
    expect(l.caffeine_mg).toBe(80); // ~3 mg/kg × 27 kg, rounded to 5
  });

  it("scales DHA by age", () => {
    expect(dhaDefault(2, "regular")).toBe(150);
    expect(dhaDefault(5, "regular")).toBe(200);
    expect(dhaDefault(13, "regular")).toBe(250);
  });
});

describe("nutritionContextFor", () => {
  it("builds the context from a profile", () => {
    const ctx = nutritionContextFor(
      { nutrition_mode: "lactation", birth_date: "1996-04-12", sex: "female", lactation_start: "2026-10-01", hpht: null },
      "mom", "2026-12-18",
    );
    expect(ctx).toEqual({ mode: "lactation", trimester: "t1", ageYears: 30, sex: "female", role: "mom", lactationMonths: 2 });
  });

  it("defaults a missing mode to prenatal (pre-feature profiles)", () => {
    expect(nutritionContextFor({}, null, "2026-12-18").mode).toBe("prenatal");
  });
});
