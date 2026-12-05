"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Maximize, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { ALL_IMAGES } from "./assets";
import { DURATION, FPS, SCENES, SCENE_LABELS, STAGE_H, STAGE_W, TOTAL_FRAMES, type SceneId } from "./cues";
import { Stage } from "./stage";

const AUDIO_SRC = "/trailer/audio/payzen-trailer.m4a";

declare global {
  interface Window {
    __trailer?: { fps: number; frames: number; width: number; height: number; ready: Promise<void>; seek: (frame: number) => Promise<void> };
  }
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function preload() {
  await Promise.all(
    ALL_IMAGES.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.src = src;
          img.decode().then(resolve, resolve);
        }),
    ),
  );
  await document.fonts.ready;
}

/** Render mode: a bare 1920×1080 stage the frame renderer seeks frame by frame. */
export function TrailerRenderSurface() {
  const [t, setT] = useState(0);
  useEffect(() => {
    const ready = preload().then(async () => {
      await nextFrame();
      await nextFrame();
    });
    window.__trailer = {
      fps: FPS,
      frames: TOTAL_FRAMES,
      width: STAGE_W,
      height: STAGE_H,
      ready,
      seek: async (frame: number) => {
        flushSync(() => setT(frame / FPS));
        await nextFrame();
        await nextFrame();
      },
    };
    return () => {
      delete window.__trailer;
    };
  }, []);
  return (
    <div style={{ position: "fixed", inset: 0, width: STAGE_W, height: STAGE_H, background: "#000" }}>
      <Stage t={t} />
    </div>
  );
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Preview mode: the trailer scaled to the window, clocked by the soundtrack, with controls. */
export function TrailerPlayer() {
  const audio = useRef<HTMLAudioElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const clock = useRef<{ base: number; at: number } | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [scale, setScale] = useState(0.5);
  const [reduced, setReduced] = useState(false);
  const [started, setStarted] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void preload().then(() => setLoaded(true));
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e!.contentRect;
      setScale(Math.min(r.width / STAGE_W, r.height / STAGE_H));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The soundtrack is the master clock while it plays; a wall clock covers any gap (e.g. audio blocked).
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const a = audio.current;
      let now: number;
      if (a && !a.paused && a.readyState >= 2) now = a.currentTime;
      else {
        const c = clock.current ?? { base: t, at: performance.now() };
        clock.current = c;
        now = c.base + (performance.now() - c.at) / 1000;
      }
      if (now >= DURATION) {
        setT(DURATION - 1 / FPS);
        setPlaying(false);
        a?.pause();
        return;
      }
      setT(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // t is only read as the starting point of the fallback clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const play = useCallback(
    (from?: number) => {
      const start = from ?? (t >= DURATION - 0.1 ? 0 : t);
      clock.current = { base: start, at: performance.now() };
      setT(start);
      setStarted(true);
      const a = audio.current;
      if (a) {
        a.currentTime = start;
        a.muted = muted;
        void a.play().catch(() => undefined);
      }
      setPlaying(true);
    },
    [t, muted],
  );
  const pause = useCallback(() => {
    audio.current?.pause();
    setPlaying(false);
  }, []);
  const seekTo = useCallback(
    (s: number) => {
      const v = Math.max(0, Math.min(DURATION - 1 / FPS, s));
      setT(v);
      clock.current = { base: v, at: performance.now() };
      if (audio.current) audio.current.currentTime = v;
      setStarted(true);
    },
    [],
  );
  const toggleMute = useCallback(() => {
    setMuted((m) => {
      if (audio.current) audio.current.muted = !m;
      return !m;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== "range") return;
      if (e.code === "Space" || e.key === "k") {
        e.preventDefault();
        if (playing) pause();
        else play();
      } else if (e.key === "m") toggleMute();
      else if (e.key === "ArrowRight") seekTo(t + 2);
      else if (e.key === "ArrowLeft") seekTo(t - 2);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing, play, pause, toggleMute, seekTo, t]);

  // Nothing autoplays (sound needs a click, and reduced-motion users get no motion until they ask):
  // until then the poster is the finished logo frame.
  const posterT = !started ? 47.5 : t;

  return (
    <div style={{ position: "fixed", inset: 0, background: "#020303", display: "flex", flexDirection: "column", color: "#F5F7F6", fontFamily: "var(--font-trailer-sans)" }}>
      <audio ref={audio} src={AUDIO_SRC} preload="auto" />
      <div ref={box} style={{ flex: 1, position: "relative", minHeight: 0, margin: "16px 16px 0" }}>
        <div style={{ position: "absolute", left: "50%", top: "50%", width: STAGE_W, height: STAGE_H, transform: `translate(-50%, -50%) scale(${scale})`, transformOrigin: "50% 50%", borderRadius: 10 / scale, overflow: "hidden", boxShadow: "0 0 0 1px rgba(245,247,246,0.06)" }}>
          <Stage t={posterT} />
          {!started ? (
            <button
              type="button"
              onClick={() => play(0)}
              aria-label="Play the PAYZEN WALLET trailer with sound"
              style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(2,3,3,0.35)", border: 0, cursor: "pointer", color: "inherit" }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 22, padding: "26px 44px 26px 30px", borderRadius: 999, background: "rgba(16,19,19,0.8)", border: "1px solid rgba(245,247,246,0.14)", fontSize: 30, fontWeight: 700, letterSpacing: "0.04em", backdropFilter: "blur(12px)" }}>
                <span style={{ width: 72, height: 72, borderRadius: 36, background: "#00C987", display: "grid", placeItems: "center" }}>
                  <Play size={32} color="#101313" fill="#101313" />
                </span>
                {loaded ? "Play trailer" : "Loading…"}
                <span style={{ fontFamily: "var(--font-trailer-mono)", fontSize: 20, color: "#A6B0AC", fontWeight: 400 }}>0:50 · sound on</span>
              </span>
            </button>
          ) : null}
        </div>
      </div>

      <div style={{ padding: "12px 24px 18px", display: "flex", alignItems: "center", gap: 14 }}>
        <CtrlButton label={playing ? "Pause" : "Play"} onClick={() => (playing ? pause() : play())}>
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </CtrlButton>
        <CtrlButton label="Restart" onClick={() => play(0)}>
          <RotateCcw size={17} />
        </CtrlButton>
        <CtrlButton label={muted ? "Unmute" : "Mute"} onClick={toggleMute}>
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </CtrlButton>
        <span style={{ fontFamily: "var(--font-trailer-mono)", fontSize: 13, color: "#A6B0AC", width: 92, textAlign: "center" }}>
          {fmt(t)} / {fmt(DURATION)}
        </span>
        <div style={{ position: "relative", flex: 1, height: 34, display: "flex", alignItems: "center" }}>
          {(Object.keys(SCENES) as SceneId[]).map((id) => (
            <span key={id} style={{ position: "absolute", left: `${(SCENES[id][0] / DURATION) * 100}%`, top: 0, fontSize: 10, letterSpacing: "0.12em", color: "#6F7A76", textTransform: "uppercase", whiteSpace: "nowrap", pointerEvents: "none" }}>
              {SCENE_LABELS[id]}
            </span>
          ))}
          <input
            type="range"
            min={0}
            max={DURATION}
            step={1 / FPS}
            value={t}
            aria-label="Trailer position"
            onChange={(e) => seekTo(Number(e.target.value))}
            style={{ width: "100%", marginTop: 14, accentColor: "#00C987" }}
          />
        </div>
        <CtrlButton label="Full screen" onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}>
          <Maximize size={17} />
        </CtrlButton>
      </div>
      {reduced ? (
        <div style={{ position: "absolute", top: 24, left: "50%", transform: "translateX(-50%)", fontSize: 13, color: "#A6B0AC", background: "rgba(16,19,19,0.85)", padding: "8px 14px", borderRadius: 999, border: "1px solid rgba(245,247,246,0.1)" }}>
          Reduced motion is on: the trailer won&apos;t autoplay. Press play to watch it anyway.
        </div>
      ) : null}
    </div>
  );
}

function CtrlButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} style={{ width: 40, height: 40, borderRadius: 20, display: "grid", placeItems: "center", background: "rgba(245,247,246,0.08)", border: "1px solid rgba(245,247,246,0.1)", color: "#F5F7F6", cursor: "pointer" }}>
      {children}
    </button>
  );
}
