"use client";
import { useEffect, useRef, useState } from "react";
import { Play, Pause } from "lucide-react";
import {
  computePeaks, formatClock, nextRate, fractionFromPointer, resolveDuration, MIN_PEAK,
} from "@/lib/voicePlayer";

const BARS = 40;
const SEEK_STEP = 5;

// Module-level so decoding happens once per URL and only one note plays at a time.
const analysisCache = new Map(); // src -> Promise<{ peaks, duration } | null>
let sharedContext = null;
let activeAudio = null;

function getAudioContext() {
  if (sharedContext) return sharedContext;
  const Ctx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
  sharedContext = Ctx ? new Ctx() : null;
  return sharedContext;
}

// Older Safari only supports the callback form of decodeAudioData.
function decode(ctx, buffer) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(buffer, resolve, reject);
    if (p && typeof p.then === "function") p.then(resolve, reject);
  });
}

function analyze(src) {
  if (!analysisCache.has(src)) {
    const job = (async () => {
      try {
        const ctx = getAudioContext();
        if (!ctx) return null;
        const res = await fetch(src);
        if (!res.ok) return null;
        const audioBuffer = await decode(ctx, await res.arrayBuffer());
        return { peaks: computePeaks(audioBuffer.getChannelData(0), BARS), duration: audioBuffer.duration };
      } catch {
        return null; // unsupported format, CORS, or expired URL: flat bars, playback still works
      }
    })();
    analysisCache.set(src, job);
  }
  return analysisCache.get(src);
}

export default function VoicePlayer({ src }) {
  const rootRef = useRef(null);
  const audioRef = useRef(null);
  const waveRef = useRef(null);
  const rafRef = useRef(0);
  const draggingRef = useRef(false);

  const [peaks, setPeaks] = useState(() => Array(BARS).fill(MIN_PEAK));
  const [decodedDuration, setDecodedDuration] = useState(0);
  const [elementDuration, setElementDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);

  const duration = resolveDuration(decodedDuration, elementDuration);
  const progress = duration ? Math.min(1, current / duration) : 0;

  // Decode lazily once the player scrolls into view
  useEffect(() => {
    if (!src || !rootRef.current) return;
    let cancelled = false;
    const run = () => analyze(src).then((r) => {
      if (cancelled || !r) return;
      setPeaks(r.peaks);
      setDecodedDuration(r.duration);
    });
    if (typeof IntersectionObserver === "undefined") { run(); return () => { cancelled = true; }; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); run(); }
    }, { rootMargin: "200px" });
    io.observe(rootRef.current);
    return () => { cancelled = true; io.disconnect(); };
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (audio) audio.pause();
      if (activeAudio === audio) activeAudio = null;
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  function tick() {
    const audio = audioRef.current;
    if (!audio) return;
    if (!draggingRef.current) setCurrent(audio.currentTime);
    rafRef.current = requestAnimationFrame(tick);
  }

  function onPlay() {
    if (activeAudio && activeAudio !== audioRef.current) activeAudio.pause();
    activeAudio = audioRef.current;
    setPlaying(true);
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }

  function onPause() {
    setPlaying(false);
    cancelAnimationFrame(rafRef.current);
    if (audioRef.current) setCurrent(audioRef.current.currentTime);
    if (activeAudio === audioRef.current) activeAudio = null;
  }

  function onEnded() {
    onPause();
    if (audioRef.current) audioRef.current.currentTime = 0;
    setCurrent(0);
  }

  function onMetadata() {
    const d = audioRef.current?.duration;
    if (Number.isFinite(d)) setElementDuration(d);
  }

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio || failed) return;
    if (audio.paused) {
      audio.playbackRate = rate;
      audio.play().catch(() => setFailed(true));
    } else {
      audio.pause();
    }
  }

  function seekTo(seconds) {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const t = Math.min(duration, Math.max(0, seconds));
    audio.currentTime = t;
    setCurrent(t);
  }

  function seekFromPointer(e) {
    const rect = waveRef.current?.getBoundingClientRect();
    if (!rect) return;
    seekTo(fractionFromPointer(e.clientX, rect.left, rect.width) * duration);
  }

  function onPointerDown(e) {
    if (!duration || failed) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    seekFromPointer(e);
  }

  function onPointerMove(e) {
    if (draggingRef.current) seekFromPointer(e);
  }

  function onPointerUp(e) {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }

  function onKeyDown(e) {
    if (!duration) return;
    if (e.key === "ArrowRight") { e.preventDefault(); seekTo(current + SEEK_STEP); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); seekTo(current - SEEK_STEP); }
    else if (e.key === "Home") { e.preventDefault(); seekTo(0); }
    else if (e.key === "End") { e.preventDefault(); seekTo(duration); }
  }

  const playedBars = Math.round(progress * BARS);
  const showElapsed = playing || current > 0;
  const clock = showElapsed ? `${formatClock(current)} / ${formatClock(duration)}` : formatClock(duration);

  return (
    <div className={`voice-player${playing ? " playing" : ""}${failed ? " failed" : ""}`} ref={rootRef}>
      <audio
        ref={audioRef} src={src} preload="metadata"
        onPlay={onPlay} onPause={onPause} onEnded={onEnded}
        onLoadedMetadata={onMetadata} onDurationChange={onMetadata}
        onError={() => setFailed(true)}
      />
      <button
        type="button" className="voice-player-toggle" onClick={togglePlay} disabled={failed}
        aria-label={playing ? "Jeda voice note" : "Putar voice note"}
      >
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
      </button>
      <div
        ref={waveRef} className="voice-player-wave"
        role="slider" tabIndex={failed ? -1 : 0} aria-label="Posisi voice note"
        aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(current)}
        aria-valuetext={`${formatClock(current)} dari ${formatClock(duration)}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}
      >
        {peaks.map((p, i) => (
          <span key={i} className={`voice-player-bar${i < playedBars ? " played" : ""}`} style={{ height: `${Math.round(p * 100)}%` }} />
        ))}
      </div>
      <span className="voice-player-time">{failed ? "Tidak bisa diputar" : clock}</span>
      <button
        type="button" className="voice-player-rate" onClick={() => setRate((r) => nextRate(r))} disabled={failed}
        aria-label={`Kecepatan putar ${rate}x`}
      >
        {rate}x
      </button>
    </div>
  );
}
