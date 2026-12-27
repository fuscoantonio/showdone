"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { levels, speakerAt, WINDOW_S, windowBars, windowOf, zoomed } from "@/lib/waveform";
import { clock } from "@/lib/time";

const BAR_PX = 3;
const NOBODY = "#5A6069";

const spanName = (s: number) => (s === Infinity ? "Whole" : s < 60 ? `${s} s` : `${s / 60} min`);

/* What a sound-alone media shows where a picture would be: its loudness
   around the playhead, coloured by who is talking, played part bright, and a
   place to seek. Zoomed from 30 s to the whole media; two minutes to begin
   with, where turns and pauses show. A flat line until the app has made it. */
export function Waveform({ externalId, perS: given, total, time, talk, onSeek }: {
  externalId: string;
  perS: number;
  total: number;
  time: number;
  talk: { start: number; end: number; color: string }[];
  onSeek: (t: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Uint8Array | null>(null);
  /* the rate it was made at, as the app says; made the first time it is asked for, so it may take a while */
  const [perS, setPerS] = useState(given);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [span, setSpan] = useState(WINDOW_S);
  const dragging = useRef(false);
  const level = useMemo(() => (peaks ? levels(peaks) : null), [peaks]);
  const { from, to } = windowOf(time, total, span);

  useEffect(() => {
    let gone = false;
    fetch(`/api/waveform/${encodeURIComponent(externalId)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const rate = Number(r.headers.get("x-per-s"));
        const b = await r.arrayBuffer();
        if (gone) return;
        if (rate > 0) setPerS(rate);
        setPeaks(new Uint8Array(b));
      })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [externalId]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  /* the wheel over the strip zooms it, and does not scroll the page */
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      setSpan((s) => zoomed(s, e.deltaY < 0 ? "in" : "out"));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !(width > 0)) return;
    const h = c.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, h);
    const n = Math.floor(width / BAR_PX);
    const heights = peaks && level ? windowBars(peaks, perS, from, to, n, level) : Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const at = from + ((i + 0.5) / n) * (to - from);
      const tall = Math.max(2, heights[i] * (h - 4));
      g.globalAlpha = at <= time ? 1 : 0.45;
      g.fillStyle = speakerAt(talk, at, NOBODY);
      g.fillRect(i * BAR_PX, (h - tall) / 2, BAR_PX - 1, tall);
    }
    g.globalAlpha = 1;
    g.fillStyle = "#EDEEF0";
    g.fillRect(Math.round(((time - from) / (to - from || 1)) * width) - 1, 0, 2, h);
  }, [peaks, level, perS, width, time, from, to, talk]);

  const timeAt = (clientX: number) => {
    const b = box.current?.getBoundingClientRect();
    return b && b.width > 0 ? Math.min(total, Math.max(0, from + ((clientX - b.left) / b.width) * (to - from))) : 0;
  };

  return (
    <div className="waveform-wrap">
      <div ref={box} className="waveform" role="slider" tabIndex={0} aria-label="Position in the sound"
           aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(time)} aria-valuetext={`${clock(time)} of ${clock(total)}`}
           data-made={peaks ? "yes" : "no"} data-from={Math.round(from)} data-to={Math.round(to)}
           onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); onSeek(timeAt(e.clientX)); }}
           onPointerMove={(e) => { setHover(timeAt(e.clientX)); if (dragging.current) onSeek(timeAt(e.clientX)); }}
           onPointerLeave={() => setHover(null)}
           onPointerUp={(e) => { dragging.current = false; e.currentTarget.releasePointerCapture(e.pointerId); }}
           onKeyDown={(e) => {
             const step = e.shiftKey ? 30 : 5;
             if (e.key === "ArrowRight") { e.preventDefault(); onSeek(Math.min(total, time + step)); }
             if (e.key === "ArrowLeft") { e.preventDefault(); onSeek(Math.max(0, time - step)); }
             if (e.key === "+" || e.key === "=") { e.preventDefault(); setSpan((s) => zoomed(s, "in")); }
             if (e.key === "-") { e.preventDefault(); setSpan((s) => zoomed(s, "out")); }
           }}>
        <canvas ref={canvas} aria-hidden="true" />
        {!peaks && <span className="waveform-note">{failed ? "The sound could not be drawn" : "Drawing the sound…"}</span>}
        {hover !== null && <span className="waveform-at" style={{ left: `${((hover - from) / (to - from || 1)) * 100}%` }}>{clock(hover)}</span>}
      </div>
      <div className="waveform-bar">
        <span className="mono">{clock(from)}</span>
        <span className="waveform-zoom" role="group" aria-label="Zoom the sound">
          <button type="button" className="icon-btn" aria-label="Zoom out" data-tip="Show more (or scroll on the sound)"
                  disabled={span === Infinity} onClick={() => setSpan((s) => zoomed(s, "out"))}>−</button>
          <span className="waveform-span" aria-live="polite">{spanName(span)}</span>
          <button type="button" className="icon-btn" aria-label="Zoom in" data-tip="Show less, closer (or scroll on the sound)"
                  disabled={span === 30} onClick={() => setSpan((s) => zoomed(s, "in"))}>+</button>
        </span>
        <span className="mono">{clock(to)}</span>
      </div>
    </div>
  );
}
