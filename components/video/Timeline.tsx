"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { moveLane, type Trait } from "@/lib/traits";
import type { Moment } from "@/lib/moments";
import type { Stretch, Voice } from "@/lib/presence";
import { full, MIN_SPAN, pageTo, panBy, share, span, tickList, tickStep, toT, WHEEL_STEP, ZOOM_STEP, zoomAt, zoomed,
         type View } from "@/lib/timeline";
import { clock } from "@/lib/time";

/* after the reader moves the view, it stops following the playhead this long */
const HANDS_OFF_MS = 5000;
const DRAG_PX = 4;

export function Timeline({ traits, moments, trait, selRef, total, time, playing, talk, voices, others, hasMoments,
                           spanOf, onPick, onSeek, onHover, onClose, onReorder, hidden, onHide, onShowAll }: {
  traits: Trait[];
  /* lanes this browser chose not to see, and how it hides and brings them back */
  hidden?: ReadonlySet<string>;
  onHide?: (slug: string) => void;
  onShowAll?: () => void;
  /* a lane dropped onto another takes its place; the whole new order, as slugs */
  onReorder?: (slugs: string[]) => void;
  moments: Moment[];
  trait: string;
  selRef: string | null;
  total: number;
  time: number;
  playing: boolean;
  talk: Stretch[];
  voices: Voice[];
  others: boolean;
  hasMoments: boolean;
  spanOf: (m: Moment) => { start: number; end: number };
  onPick: (m: Moment) => void;
  onSeek: (t: number) => void;
  onHover: (t: number | null) => void;
  onClose: () => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const refocus = useRef<string | null>(null);
  const placeLane = (moved: string, onto: string) => onReorder?.(moveLane(traits.map((t) => t.slug), moved, onto));
  /* a lane moved from the keyboard keeps the focus on its name in its new place */
  useEffect(() => {
    const slug = refocus.current;
    if (!slug) return;
    refocus.current = null;
    const seen = traits.filter((t) => !hidden?.has(t.slug));
    lanes.current?.querySelectorAll<HTMLElement>(".lane-name.movable")[seen.findIndex((t) => t.slug === slug)]?.focus();
  }, [traits, hidden]);
  const [view, setView] = useState<View>(() => full(total));
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const lanes = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const viewNow = useRef(view);
  viewNow.current = view;

  useEffect(() => { setView(full(total)); }, [total]);

  const track = () => lanes.current?.querySelector<HTMLElement>(".lane-track, .talk") ?? null;
  useEffect(() => {
    const el = lanes.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(track()?.clientWidth ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /* null off the tracks: the trait names beside them are not a place in the video */
  const at = (clientX: number) => {
    const r = track()?.getBoundingClientRect();
    if (!r || clientX < r.left || clientX > r.right) return null;
    return toT(clientX - r.left, viewNow.current, r.width);
  };
  const move = (v: View) => { touched.current = Date.now(); setView(v); };

  useEffect(() => {
    if (!playing || Date.now() - touched.current < HANDS_OFF_MS) return;
    const next = pageTo(view, total, time);
    if (next !== view) setView(next);
  }, [time, playing]);

  /* Ctrl+scroll covers a trackpad's pinch, which arrives as one. Not passive,
     or the browser's own zoom would run too. */
  useEffect(() => {
    const el = lanes.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const t = at(e.clientX);
      if (t === null) return;
      const v = viewNow.current;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        move(zoomAt(v, total, e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP, t));
      } else if (zoomed(v, total) && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        e.preventDefault();
        const px = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const w = track()?.clientWidth || 1;
        move(panBy(v, total, (px / w) * span(v)));
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [total]);

  const press = useRef<{ x: number; from: View; dragging: boolean } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button") || at(e.clientX) === null) return;
    press.current = { x: e.clientX, from: viewNow.current, dragging: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p) {
      if (!p.dragging && Math.abs(e.clientX - p.x) > DRAG_PX && zoomed(p.from, total)) p.dragging = true;
      if (p.dragging) {
        const w = track()?.clientWidth || 1;
        move(panBy(p.from, total, ((p.x - e.clientX) / w) * span(p.from)));
        return;
      }
    }
    if (e.pointerType === "touch") return;
    const t = at(e.clientX);
    setHover(t);
    onHover(t);
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (p && !p.dragging) {
      const t = at(e.clientX);
      if (t !== null) onSeek(t);
    }
  };
  const onLeave = () => { setHover(null); onHover(null); };

  const zoom = (factor: number) => move(zoomAt(view, total, factor, time >= view.from && time <= view.to ? time : (view.from + view.to) / 2));
  const byTrait = useMemo(
    () => new Map(traits.map((L) => [L.slug, moments.filter((m) => m.trait === L.slug)])), [traits, moments]);
  const step = tickStep(view, width || 600);
  const isZoomed = zoomed(view, total);
  const inView = (t: number) => t >= view.from && t <= view.to;

  return (
    <section aria-labelledby="heat-h" className="panel timeline">
      <div className="panel-head tl-head">
        <h2 id="heat-h" className="h2">Timeline</h2>
        <span className="note mono" aria-live="polite">{clock(view.from)}–{clock(view.to)}</span>
        {!!hidden?.size && hasMoments && (
          <button type="button" className="btn-text tl-hidden" onClick={onShowAll}
                  data-tip={traits.filter((t) => hidden.has(t.slug)).map((t) => t.name).join(", ")}>
            {hidden.size} hidden · show
          </button>
        )}
        <div className="spacer" />
        <span className="note tl-hint">{hasMoments ? "Ctrl+scroll to zoom, drag to move, click to go there." : "Who is talking when."}</span>
        <div className="tl-zoom" role="group" aria-label="Zoom">
          <button type="button" className="pbtn" aria-label="Zoom out" disabled={!isZoomed} onClick={() => zoom(1 / ZOOM_STEP)}>−</button>
          <button type="button" className="pbtn" aria-label="Zoom in" disabled={span(view) <= MIN_SPAN} onClick={() => zoom(ZOOM_STEP)}>+</button>
          <button type="button" className="pbtn labelled" disabled={!isZoomed} onClick={() => move(full(total))}>Fit</button>
        </div>
        <button type="button" className="close" aria-label="Close the timeline" onClick={onClose}>×</button>
      </div>
      {!hasMoments && <p className="empty lanes-empty">Moments are not available here yet.</p>}

      {/* always there, shown only when zoomed in: its room is kept, so zooming
          never changes the timeline's height and the video above stays still */}
      <Overview total={total} view={view} moments={moments} traits={traits} spanOf={spanOf} time={time}
                shown={isZoomed} onMove={(v) => move(v)} />

      <div className={`lanes${isZoomed ? " zoomed" : ""}`} ref={lanes}
           onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onLeave}>
        {hasMoments && traits.map((L) => hidden?.has(L.slug) ? null : (
          <div key={L.slug} className={`lane${over === L.slug && dragging && dragging !== L.slug ? " drop-here" : ""}`}
               style={{ opacity: trait !== "all" && trait !== L.slug ? 0.35 : 1 }}
               onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(L.slug); } }}
               onDrop={(e) => { e.preventDefault(); if (dragging) placeLane(dragging, L.slug); setDragging(null); setOver(null); }}>
            <div className={`lane-name${onReorder ? " movable" : ""}`} draggable={!!onReorder} tabIndex={onReorder ? 0 : undefined}
                 aria-label={onReorder ? `${L.name} lane. Drag it, or press Alt and an arrow, to move it` : undefined}
                 data-tip={onReorder ? "Drag to move this lane" : undefined}
                 onPointerDown={(e) => { if (onReorder) e.stopPropagation(); }}
                 onDragStart={(e) => { setDragging(L.slug); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", L.slug); }}
                 onDragEnd={() => { setDragging(null); setOver(null); }}
                 onKeyDown={(e) => {
                   if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                   const seen = traits.filter((t) => !hidden?.has(t.slug));
                   const onto = seen[seen.indexOf(L) + (e.key === "ArrowUp" ? -1 : 1)];
                   if (!onto) return;
                   e.preventDefault();
                   placeLane(L.slug, onto.slug);
                   refocus.current = L.slug;
                 }}>
              <span className="swatch" style={{ background: L.color }} />{L.short}
            </div>
            {onHide && (
              <button type="button" className="lane-hide" aria-label={`Hide the ${L.name} lane`} data-tip="Hide this lane"
                      onPointerDown={(e) => e.stopPropagation()} onClick={() => onHide(L.slug)}>×</button>
            )}
            <div className="lane-track">
              {(byTrait.get(L.slug) ?? []).map((m) => {
                const c = spanOf(m);
                if (c.end < view.from || c.start > view.to) return null;
                const on = m.key === selRef;
                return (
                  <button key={m.key} type="button" className={`mark${on ? " on" : ""}`}
                          aria-label={`Jump to ${L.short} at ${clock(c.start)}`} aria-current={on ? "true" : undefined}
                          data-tip-head={`${L.name}, ${clock(c.start)} to ${clock(c.end)}`} data-tip={m.why}
                          onClick={() => onPick(m)}
                          style={{ left: share(c.start, view), width: `max(3px, ${(((c.end - c.start) / span(view)) * 100).toFixed(3)}%)`,
                                   background: L.color, opacity: +(0.4 + 0.12 * m.heat).toFixed(2) }} />
                );
              })}
            </div>
          </div>
        ))}
        <div className="lane">
          <div className="lane-name plain">Who&apos;s talking</div>
          <div className="talk" aria-hidden="true">
            {talk.filter((s) => s.end >= view.from && s.start <= view.to).map((s, i) => (
              <span key={i} style={{ left: share(s.start, view), width: `${(((s.end - s.start) / span(view)) * 100).toFixed(3)}%`, background: s.color }} />
            ))}
          </div>
        </div>
        {inView(time) && <div aria-hidden="true" className="playhead" style={{ left: `calc(var(--label) + 12px + (100% - var(--label) - 12px) * ${((time - view.from) / span(view)).toFixed(4)})` }} />}
        {hover !== null && (
          <div aria-hidden="true" className={`tl-cursor${(hover - view.from) / span(view) > 0.85 ? " flip" : ""}`}
               style={{ left: `calc(var(--label) + 12px + (100% - var(--label) - 12px) * ${((hover - view.from) / span(view)).toFixed(4)})` }}>
            <span>{clock(hover)}</span>
          </div>
        )}
      </div>
      <div className="axis-row" aria-hidden="true">
        <div className="lane-name" />
        <div className="axis tl-axis">
          {tickList(view, step).map((t) => (
            <span key={t} style={{ left: share(t, view) }}>{clock(t)}</span>
          ))}
        </div>
      </div>
      {voices.length > 0 && (
        <ul className="legend" aria-label="Who's talking, by colour">
          {voices.map((v) => <li key={v.name}><i style={{ background: v.color }} />{v.name}</li>)}
          {others && <li><i style={{ background: "#2A2D33", outline: "1px solid #4A5058" }} />everyone else</li>}
        </ul>
      )}
    </section>
  );
}

function Overview({ total, view, moments, traits, spanOf, time, shown, onMove }: {
  total: number; view: View; moments: Moment[]; traits: Trait[]; spanOf: (m: Moment) => { start: number; end: number };
  time: number; shown: boolean; onMove: (v: View) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const grab = useRef<{ x: number; from: View } | null>(null);
  const all = full(total);
  const color = (slug: string) => traits.find((L) => L.slug === slug)?.color ?? "#8C929B";
  const tAt = (clientX: number) => {
    const r = bar.current?.getBoundingClientRect();
    return r ? toT(clientX - r.left, all, r.width) : 0;
  };
  return (
    <div className={`tl-overview${shown ? "" : " off"}`} ref={bar} aria-hidden={!shown} aria-label="The whole length; drag the window to move" role="presentation"
         onPointerDown={(e) => {
           e.currentTarget.setPointerCapture(e.pointerId);
           const t = tAt(e.clientX);
           const s = span(view);
           const from = t >= view.from && t <= view.to ? view : { from: t - s / 2, to: t + s / 2 };
           grab.current = { x: e.clientX, from };
           if (from !== view) onMove(panBy(from, total, 0));
         }}
         onPointerMove={(e) => {
           const g = grab.current;
           const w = bar.current?.clientWidth || 1;
           if (g) onMove(panBy(g.from, total, ((e.clientX - g.x) / w) * span(all)));
         }}
         onPointerUp={(e) => { grab.current = null; e.currentTarget.releasePointerCapture(e.pointerId); }}>
      {moments.map((m) => {
        const c = spanOf(m);
        return <i key={m.key} style={{ left: share(c.start, all), width: `max(2px, ${(((c.end - c.start) / span(all)) * 100).toFixed(3)}%)`, background: color(m.trait) }} />;
      })}
      <b className="tl-window" style={{ left: share(view.from, all), width: `${((span(view) / span(all)) * 100).toFixed(3)}%` }} />
      <u style={{ left: share(time, all) }} />
    </div>
  );
}
