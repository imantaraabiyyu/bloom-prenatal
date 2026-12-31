import { describe, it, expect } from "vitest";
import { niceTicks, formatSigned, formatAmount, tooltipLeft } from "./chart.js";

describe("niceTicks", () => {
  it("uses a round step that covers the max", () => {
    expect(niceTicks(12)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
  });

  it("always ends at or above the max", () => {
    [7, 13, 26, 41, 99, 0.7].forEach((m) => {
      const t = niceTicks(m);
      expect(t[0]).toBe(0);
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(m);
    });
  });

  it("falls back to [0, 1] for empty ranges", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(-5)).toEqual([0, 1]);
    expect(niceTicks(NaN)).toEqual([0, 1]);
  });
});

describe("formatSigned", () => {
  it("prefixes + and a real minus sign", () => {
    expect(formatSigned(0.84)).toBe("+0.8");
    expect(formatSigned(-0.3)).toBe("−0.3");
  });

  it("shows zero without a sign, including values that round to zero", () => {
    expect(formatSigned(0)).toBe("0.0");
    expect(formatSigned(-0.04)).toBe("0.0");
  });

  it("respects the digits argument", () => {
    expect(formatSigned(1.236, 2)).toBe("+1.24");
  });
});

describe("formatAmount", () => {
  it("rounds by magnitude and drops trailing zeros", () => {
    expect(formatAmount(54)).toBe("54");
    expect(formatAmount(12.34)).toBe("12.3");
    expect(formatAmount(0.456)).toBe("0.46");
    expect(formatAmount(150.6)).toBe("151");
    expect(formatAmount(2.5)).toBe("2.5");
  });

  it("returns 0 for non-numbers", () => {
    expect(formatAmount(NaN)).toBe("0");
    expect(formatAmount(undefined)).toBe("0");
  });
});

describe("tooltipLeft", () => {
  it("places the tooltip right of the anchor when it fits", () => {
    expect(tooltipLeft(100, 600, 200)).toBe(112);
  });

  it("flips to the left near the right edge", () => {
    expect(tooltipLeft(500, 600, 200)).toBe(288);
  });

  it("never goes past the left edge", () => {
    expect(tooltipLeft(80, 150, 200)).toBe(0);
  });
});
