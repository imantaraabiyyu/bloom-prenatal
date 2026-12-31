// Pure helpers for components/VoicePlayer.js (waveform, clock, speed, seeking).
export const PLAYBACK_RATES = [1, 1.5, 2];
export const MIN_PEAK = 0.08;

// One normalized peak (0..1) per bar; silent stretches keep a visible minimum height.
export function computePeaks(channelData, bars) {
  const n = Math.max(1, Math.floor(bars) || 1);
  const len = channelData?.length || 0;
  if (!len) return Array(n).fill(MIN_PEAK);
  const raw = new Array(n).fill(0);
  for (let b = 0; b < n; b++) {
    const start = Math.floor((b * len) / n);
    const end = Math.max(start + 1, Math.floor(((b + 1) * len) / n));
    let peak = 0;
    for (let i = start; i < end && i < len; i++) {
      const v = Math.abs(channelData[i]);
      if (v > peak) peak = v;
    }
    raw[b] = peak;
  }
  const max = Math.max(...raw);
  if (!max) return Array(n).fill(MIN_PEAK);
  return raw.map((p) => Math.max(MIN_PEAK, p / max));
}

export function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function nextRate(rate) {
  const i = PLAYBACK_RATES.indexOf(rate);
  return i === -1 ? PLAYBACK_RATES[0] : PLAYBACK_RATES[(i + 1) % PLAYBACK_RATES.length];
}

export function fractionFromPointer(clientX, left, width) {
  if (!(width > 0)) return 0;
  return Math.min(1, Math.max(0, (clientX - left) / width));
}

// MediaRecorder webm often reports Infinity until fully read, so prefer the decoded length.
export function resolveDuration(decodedDuration, elementDuration) {
  if (Number.isFinite(decodedDuration) && decodedDuration > 0) return decodedDuration;
  if (Number.isFinite(elementDuration) && elementDuration > 0) return elementDuration;
  return 0;
}
