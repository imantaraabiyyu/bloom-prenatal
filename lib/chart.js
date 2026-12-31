// Pure helpers for SVG charts (components/ChartFrame.js and the Kicks bar chart).

// Evenly spaced ticks from 0 with a 1/2/2.5/5 × 10^n step, ending at or above max.
export function niceTicks(max, target = 4) {
  if (!(max > 0)) return [0, 1];
  const rough = max / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) || 10 * mag;
  const ticks = [];
  for (let v = 0; v < max + step * 1e-9; v += step) ticks.push(round(v));
  if (ticks[ticks.length - 1] < max) ticks.push(round(ticks[ticks.length - 1] + step));
  return ticks;
}

function round(v) {
  return Math.round(v * 1e6) / 1e6;
}

export function formatSigned(v, digits = 1) {
  const n = Number(v) || 0;
  const fixed = Math.abs(n).toFixed(digits);
  if (Number(fixed) === 0) return (0).toFixed(digits);
  return `${n > 0 ? "+" : "−"}${fixed}`;
}

// Compact nutrient amount: whole numbers from 100, one decimal from 10, two below; no trailing zeros.
export function formatAmount(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return String(Number(n.toFixed(digits)));
}

// Tooltip sits right of the anchor, flips left near the right edge, never past the left edge.
export function tooltipLeft(anchorX, frameWidth, tooltipWidth, gap = 12) {
  const right = anchorX + gap;
  if (right + tooltipWidth <= frameWidth) return right;
  return Math.max(0, anchorX - gap - tooltipWidth);
}
