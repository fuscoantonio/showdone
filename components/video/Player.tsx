"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACTUAL_MS, actualRate, along, barKey, keyAction, lagging, onMediaError, PLAY_RATES, skimAt, type Sample, stepRate, storedFrom, timeAt, type Span } from "@/lib/playback";
import { BUFFERING, ENDED, PAUSED, PLAYING, rateLabel, type Report } from "@/lib/player";
import { browserStorage, readRaw, writeRaw } from "@/lib/store";
import { clock, span as range } from "@/lib/time";
import { seekRows, under } from "@/lib/timeline";
import type { Seek } from "./Screen";
import { Waveform } from "./Waveform";

const PLAY_RATE_KEY = "playrate.v1";

export type Marker = { key: string; t: number; end: number; color: string; label: string; why: string };

const IDLE_MS = 2500;

/* Reports to the screen exactly what the YouTube embed reports (position,
   state, speed), so everything that follows the video works with either. */
export function Player({ externalId, src, start, total, cover, frameStep, sound, talk, markers, spans, seek, skimming, skimRate, onReport,
                         onPrev, onNext, tools, peek }: {
  externalId: string;
  src: string;
  /* shown, not played */
  start: number;
  total: number;
  cover: string | null;
  /* how far apart the stored keyframes are: a hover asks once per frame */
  frameStep: number;
  /* sound alone: its waveform stands where a picture would, and there are no frames to preview */
  sound: { perS: number } | null;
  talk: { start: number; end: number; color: string }[];
  markers: Marker[];
  spans: Span[];
  seek: Seek | null;
  skimming: boolean;
  skimRate: number;
  onReport: (r: Report) => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  tools: React.ReactNode;
  peek: number | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState(src);
  const [t, setT] = useState(0);
  const [duration, setDuration] = useState(total);
  const [paused, setPaused] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [playRate, setPlayRate] = useState(1);
  const [broken, setBroken] = useState("");
  const [pip, setPip] = useState(false);
  const retried = useRef(false);
  const resume = useRef<{ t: number; play: boolean } | null>(null);
  const report = useRef(onReport);
  useEffect(() => { report.current = onReport; });

  useEffect(() => {
    setPlayRate(storedFrom(readRaw(browserStorage(), PLAY_RATE_KEY), PLAY_RATES, 1));
    setPip(typeof document !== "undefined" && "pictureInPictureEnabled" in document && !!document.pictureInPictureEnabled);
    box.current = video.current?.closest(".player") ?? null;
  }, []);

  const pacing = useRef({ skimming, skimRate, playRate, spans });
  pacing.current = { skimming, skimRate, playRate, spans };
  const prevT = useRef<number | null>(null);
  const [mode, setMode] = useState<"skim" | "moment" | null>(null);
  const samples = useRef<Sample[]>([]);
  const lastShown = useRef(0);
  const [actual, setActual] = useState<number | null>(null);
  const [starved, setStarved] = useState(false);
  const modeNow = useRef<"skim" | "moment" | null>(null);
  const pace = useCallback(() => {
    const v = video.current;
    if (!v) return;
    const s = pacing.current;
    let want = s.playRate;
    let m: "skim" | "moment" | null = null;
    if (s.skimming) {
      const d = skimAt(s.spans, prevT.current, v.currentTime);
      if (d.back !== null && v.currentTime - d.back > 0.1) v.currentTime = d.back;
      prevT.current = d.back ?? v.currentTime;
      if (!d.inside) want = s.skimRate;
      m = d.inside ? "moment" : "skim";
    } else prevT.current = null;
    if (v.playbackRate !== want) v.playbackRate = want;
    if (m !== modeNow.current) { modeNow.current = m; setMode(m); samples.current = []; setActual(null); }
    if (m) {
      const now = performance.now(), list = samples.current, last = list[list.length - 1];
      /* a jump (a seek, the step back to a moment's start) starts the measure again */
      if (last && Math.abs(v.currentTime - last.media - (want * (now - last.wall)) / 1000) > 2) list.length = 0;
      list.push({ wall: now, media: v.currentTime });
      while (list.length > 2 && now - list[0].wall > ACTUAL_MS) list.shift();
      if (now - lastShown.current > 400) {
        lastShown.current = now;
        const a = actualRate(list);
        setActual(a === null ? null : Math.round(a * 10) / 10);
        setStarved(!v.paused && v.readyState < 3);
      }
    }
  }, []);
  useEffect(() => { pace(); }, [skimming, skimRate, playRate, spans, pace]);

  /* every frame while playing: `timeupdate` alone comes only four times a second */
  const tell = useCallback((state?: number) => {
    const v = video.current;
    if (!v) return;
    pace();
    setT(v.currentTime);
    report.current({ time: v.currentTime, state, rate: v.playbackRate });
  }, [pace]);
  useEffect(() => {
    if (paused) return;
    let raf = 0;
    const loop = () => { tell(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [paused, tell]);

  /* Also run once on mounting: the browser can read the metadata, or fail on a
     link already expired, before the page's script is listening, and neither
     event is sent twice. */
  const opened = useRef(false);
  const ready = useRef(() => {});
  ready.current = () => {
    const v = video.current;
    if (!v) return;
    if (Number.isFinite(v.duration)) setDuration(v.duration);
    pace();
    if (resume.current) {
      v.currentTime = resume.current.t;
      if (resume.current.play) v.play().catch(() => {});
      resume.current = null;
    } else if (!opened.current && done.current === -1 && start > 0) {
      v.currentTime = start;
      setT(start);
    }
    opened.current = true;
  };
  useEffect(() => {
    const v = video.current;
    if (v?.error) failed();
    else if ((v?.readyState ?? 0) >= 1) ready.current();
  }, []);

  const done = useRef(-1);
  useEffect(() => {
    const v = video.current;
    if (!v || !seek || seek.n === done.current) return;
    done.current = seek.n;
    v.currentTime = seek.t;
    if (seek.play !== false) v.play().catch(() => { /* refused without a gesture: the play button is there */ });
    tell();
  }, [seek, tell]);

  function toggle() {
    const v = video.current;
    if (!v) return;
    if (v.paused || v.ended) v.play().catch(() => {});
    else v.pause();
  }
  function seekBy(by: number) {
    const v = video.current;
    if (!v) return;
    v.currentTime = Math.min(Math.max(0, v.currentTime + by), duration || v.duration || 0);
    tell();
  }
  function seekTo(to: number) {
    const v = video.current;
    if (!v) return;
    v.currentTime = to;
    tell();
  }
  function changeRate(r: number) {
    setPlayRate(r);
    writeRaw(browserStorage(), PLAY_RATE_KEY, String(r));
  }
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else box.current?.requestFullscreen?.().catch(() => {});
  }
  function toggleMute() {
    const v = video.current;
    if (v) v.muted = !v.muted;
  }
  async function pictureInPicture() {
    const v = video.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch { /* refused: the video plays on here */ }
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    const a = keyAction(e.key, { ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey }, {
      tag: el?.tagName ?? "body", type: (el as HTMLInputElement | null)?.type, editable: !!el?.isContentEditable,
      role: el?.getAttribute?.("role") ?? null,
    });
    if (!a) return;
    e.preventDefault();
    if (a.kind === "toggle") toggle();
    else if (a.kind === "seek") seekBy(a.by);
    else if (a.kind === "rate") changeRate(stepRate(playRate, a.dir));
    else if (a.kind === "fullscreen") fullscreen();
    else if (a.kind === "mute") toggleMute();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  async function failed() {
    const v = video.current;
    const decision = onMediaError(v?.error?.code ?? 0, retried.current);
    if (decision === "ignore") return;
    if (decision === "fail") {
      setBroken("The media stopped loading, and a fresh link did not help. Reload the page to try again.");
      return;
    }
    retried.current = true;
    /* before the metadata there is no place yet: the fresh link opens where
       the page meant to (`ready`), not at 0:00 */
    resume.current = opened.current ? { t: v?.currentTime ?? t, play: !paused } : null;
    try {
      const res = await fetch(`/api/recording/${encodeURIComponent(externalId)}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.url !== "string") throw new Error();
      setUrl(body.url);
    } catch {
      setBroken("The link to the media ran out and a fresh one could not be had. Reload the page to try again.");
    }
  }

  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const onBar = useRef(false);
  const idleTimer = useRef(0);
  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => { if (!onBar.current) setIdle(true); }, IDLE_MS);
  }, []);
  useEffect(() => {
    const change = () => { setFull(document.fullscreenElement === box.current && !!box.current); wake(); };
    document.addEventListener("fullscreenchange", change);
    return () => { document.removeEventListener("fullscreenchange", change); window.clearTimeout(idleTimer.current); };
  }, [wake]);
  useEffect(() => {
    const b = box.current;
    if (!b || !full) return;
    b.addEventListener("pointermove", wake);
    return () => b.removeEventListener("pointermove", wake);
  }, [full, wake]);
  useEffect(() => { box.current?.classList.toggle("idle", full && idle && !paused); }, [full, idle, paused]);

  const [hover, setHover] = useState<{ t: number; x: number; w: number } | null>(null);
  const hoverAt = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const b = bar.current?.getBoundingClientRect();
    if (!b || !(b.width > 0)) return;
    setHover({ t: timeAt(e.clientX, b.left, b.width, duration), x: e.clientX - b.left, w: b.width });
  };

  const dragging = useRef(false);
  const barTo = (x: number) => {
    const b = bar.current?.getBoundingClientRect();
    if (b) seekTo(timeAt(x, b.left, b.width, duration));
  };

  const end = duration || total;
  const barW = bar.current?.clientWidth ?? 0;
  const seen = hover ?? (peek !== null && barW > 0 ? { t: peek, x: (Math.min(Math.max(peek, 0), end) / (end || 1)) * barW, w: barW } : null);
  const shot = seen ? Math.floor(seen.t / frameStep) * frameStep : 0;
  const there = seen ? under(markers, seen.t) : [];
  const rows = seekRows([...new Set(markers.map((m) => m.label))]);
  const bands = Math.max(1, new Set(rows.values()).size);
  const now = full ? under(markers, t) : [];
  return (
    <>
      <div className={`screen own${sound ? " sound" : ""}`}>
        {sound && <Waveform externalId={externalId} perS={sound.perS} total={end} time={t} talk={talk} onSeek={seekTo} />}
        <video ref={video} src={url} preload="metadata" playsInline
               poster={cover ?? undefined}
               onClick={toggle}
               onLoadedMetadata={() => ready.current()}
               onTimeUpdate={() => tell()}
               onPlay={() => { setPaused(false); tell(PLAYING); }}
               onPlaying={() => { retried.current = false; setBroken(""); tell(PLAYING); }}
               onPause={() => { setPaused(true); tell(PAUSED); }}
               onWaiting={() => tell(BUFFERING)}
               onEnded={() => { setPaused(true); tell(ENDED); }}
               onRateChange={() => tell()}
               onVolumeChange={(e) => { setMuted(e.currentTarget.muted); setVolume(e.currentTarget.volume); }}
               onError={failed} />
        {broken && <p className="broken" role="alert">{broken}</p>}
      </div>
      {now.length > 0 && (
        <div className="pnow" aria-hidden="true">
          {now.map((m) => (
            <span key={m.key}><i style={{ background: m.color }} /><b>{m.label}</b> {range(m.t, m.end)}{m.why ? `: ${m.why}` : ""}</span>
          ))}
        </div>
      )}
      <div className="pbar" onPointerEnter={() => { onBar.current = true; }} onPointerLeave={() => { onBar.current = false; }}>
        {seen && (
          <div className="seek-preview" aria-hidden="true" style={{ left: Math.min(Math.max(seen.x - 90, 0), Math.max(0, seen.w - 180)) }}>
            {!sound && <img key={shot} src={`/api/frame/${encodeURIComponent(externalId)}/${shot}`} alt=""
                 onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />}
            <span className="seek-preview-time">{clock(seen.t)}</span>
            {there.map((m) => <span key={m.key} className="seek-preview-moment"><i style={{ background: m.color }} />{m.label}</span>)}
          </div>
        )}
        <div ref={bar} className="seekbar" role="slider" tabIndex={0} aria-label="Position"
             aria-valuemin={0} aria-valuemax={Math.round(end)} aria-valuenow={Math.round(t)}
             aria-valuetext={`${clock(t)} of ${clock(end)}`}
             onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); barTo(e.clientX); }}
             onPointerMove={(e) => { if (dragging.current) barTo(e.clientX); hoverAt(e); }}
             onPointerLeave={() => setHover(null)}
             onPointerUp={(e) => { dragging.current = false; e.currentTarget.releasePointerCapture(e.pointerId); }}
             onKeyDown={(e) => {
               const to = barKey(e.key, t, end);
               if (to === null) return;
               e.preventDefault();
               seekTo(to);
             }}>
          <span className="seek-ranges" aria-hidden="true" style={{ height: bands * 4 }}>
            {markers.map((m) => (
              <i key={m.key} style={{ left: along(m.t, end), width: `max(2px, ${along(m.end - m.t, end)})`,
                                      bottom: (rows.get(m.label) ?? 0) * 4, background: m.color }} />
            ))}
          </span>
          <span className="seek-track" aria-hidden="true">
            <span className="seek-done" style={{ width: along(t, end) }} />
            <span className="seek-knob" style={{ left: along(t, end) }} />
          </span>
        </div>
        <div className="pbuttons">
          <button type="button" className="pbtn" onClick={toggle} aria-label={paused ? "Play" : "Pause"}>
            {paused
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>}
          </button>
          <button type="button" className="pbtn" onClick={onPrev ?? undefined} disabled={!onPrev}
                  aria-label="Previous moment" data-tip="Previous moment ( [ )">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
          </button>
          <button type="button" className="pbtn" onClick={onNext ?? undefined} disabled={!onNext}
                  aria-label="Next moment" data-tip="Next moment ( ] )">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
          </button>
          <button type="button" className="pbtn" onClick={toggleMute} aria-label={muted ? "Sound on" : "Mute"} aria-pressed={muted}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
              {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M17 8a5 5 0 0 1 0 8" />}
            </svg>
          </button>
          <input type="range" className="pvolume" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="Volume"
                 onChange={(e) => { const v = video.current; if (v) { v.volume = Number(e.target.value); v.muted = v.volume === 0; } }} />
          <span className="ptime">{clock(t)} / {clock(end)}</span>
          {mode && (
            <span className={`pmode ${mode}`} role="status"
                  data-tip={mode === "skim" ? "Skimming: racing through the stretch between moments" : "Skimming: inside a moment, at your playing speed"}>
              {mode === "skim" ? `Skimming ${rateLabel(skimRate)}` : `In a moment · ${rateLabel(playRate)}`}
              {lagging(actual, mode === "skim" ? skimRate : playRate) && ` · actual ${rateLabel(actual as number)}`}
              {starved && " · loading"}
            </span>
          )}
          <div className="spacer" />
          {tools}
          <label className="speed">
            <span className="speed-word">Speed</span>
            <select value={String(playRate)} onChange={(e) => changeRate(Number(e.target.value))}>
              {PLAY_RATES.map((r) => <option key={r} value={String(r)}>{rateLabel(r)}</option>)}
            </select>
          </label>
          {pip && (
            <button type="button" className="pbtn" onClick={pictureInPicture} aria-label="Picture in picture">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" /><rect x="12" y="11" width="7" height="6" rx="1" fill="currentColor" />
              </svg>
            </button>
          )}
          <button type="button" className="pbtn" onClick={fullscreen} aria-label="Full screen">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
          </button>
        </div>
      </div>
    </>
  );
}
