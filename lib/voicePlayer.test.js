import { describe, it, expect } from "vitest";
import {
  computePeaks, formatClock, nextRate, fractionFromPointer, resolveDuration, MIN_PEAK, PLAYBACK_RATES,
} from "./voicePlayer.js";

describe("computePeaks", () => {
  it("returns one value per bar with the loudest bar at 1", () => {
    const data = new Float32Array([0.1, 0.2, 0.5, 0.25, 0.05, 0.1, 0.4, 0.2]);
    const peaks = computePeaks(data, 4);
    expect(peaks).toHaveLength(4);
    expect(Math.max(...peaks)).toBe(1);
    // segment peaks 0.2, 0.5, 0.1, 0.4 normalized by 0.5
    [0.4, 1, 0.2, 0.8].forEach((v, i) => expect(peaks[i]).toBeCloseTo(v));
  });

  it("uses absolute values so negative samples count", () => {
    const peaks = computePeaks(new Float32Array([-0.8, 0.1, 0.4, -0.2]), 2);
    expect(peaks[0]).toBe(1);
    expect(peaks[1]).toBeCloseTo(0.5);
  });

  it("keeps silent stretches at the minimum height", () => {
    const peaks = computePeaks(new Float32Array([0, 0, 0, 0, 1, 1]), 3);
    expect(peaks[0]).toBe(MIN_PEAK);
    expect(peaks[1]).toBe(MIN_PEAK);
    expect(peaks[2]).toBe(1);
  });

  it("handles fewer samples than bars", () => {
    const peaks = computePeaks(new Float32Array([0.5, 1]), 5);
    expect(peaks).toHaveLength(5);
    expect(peaks.every((p) => p >= MIN_PEAK && p <= 1)).toBe(true);
  });

  it("returns flat bars for empty, missing, or fully silent audio", () => {
    expect(computePeaks(new Float32Array(0), 3)).toEqual([MIN_PEAK, MIN_PEAK, MIN_PEAK]);
    expect(computePeaks(null, 2)).toEqual([MIN_PEAK, MIN_PEAK]);
    expect(computePeaks(new Float32Array(10), 2)).toEqual([MIN_PEAK, MIN_PEAK]);
  });
});

describe("formatClock", () => {
  it("formats minutes and zero-padded seconds", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(5)).toBe("0:05");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(600)).toBe("10:00");
    expect(formatClock(3599.6)).toBe("59:59");
  });

  it("falls back to 0:00 for unknown durations", () => {
    expect(formatClock(NaN)).toBe("0:00");
    expect(formatClock(Infinity)).toBe("0:00");
    expect(formatClock(-3)).toBe("0:00");
  });
});

describe("nextRate", () => {
  it("cycles 1 → 1.5 → 2 → 1", () => {
    expect(PLAYBACK_RATES).toEqual([1, 1.5, 2]);
    expect(nextRate(1)).toBe(1.5);
    expect(nextRate(1.5)).toBe(2);
    expect(nextRate(2)).toBe(1);
  });

  it("resets unknown rates to 1", () => {
    expect(nextRate(0.75)).toBe(1);
    expect(nextRate(undefined)).toBe(1);
  });
});

describe("fractionFromPointer", () => {
  it("maps a pointer position inside the bar", () => {
    expect(fractionFromPointer(150, 100, 200)).toBe(0.25);
  });

  it("clamps outside the bar", () => {
    expect(fractionFromPointer(50, 100, 200)).toBe(0);
    expect(fractionFromPointer(400, 100, 200)).toBe(1);
  });

  it("returns 0 for a zero-width bar", () => {
    expect(fractionFromPointer(150, 100, 0)).toBe(0);
  });
});

describe("resolveDuration", () => {
  it("prefers the decoded duration", () => {
    expect(resolveDuration(75.2, Infinity)).toBe(75.2);
  });

  it("falls back to a finite element duration", () => {
    expect(resolveDuration(0, 42)).toBe(42);
    expect(resolveDuration(undefined, 42)).toBe(42);
  });

  it("returns 0 when neither is usable", () => {
    expect(resolveDuration(NaN, Infinity)).toBe(0);
    expect(resolveDuration(null, NaN)).toBe(0);
  });
});
