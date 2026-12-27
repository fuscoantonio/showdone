"use client";

import { useEffect, useRef, useState } from "react";
import { dragSide, dragTl, dragTx, dragVideo, keyed, sideMax, SIDE, storedArrangement, storedPanels, storedSizes, TL, TX, txMax, VIDEO,
         type Arrangement, type Panels, type Sizes } from "@/lib/layout";
import { browserStorage, parseJson, readRaw, writeRaw } from "@/lib/store";

const KEY = "layout.v1";

/* The server and the first render use the defaults (the server has no
   storage, and both renders must match); the stored ones arrive just after. */
export function useSizes() {
  const [sizes, setSizes] = useState(() => storedSizes(null));
  useEffect(() => { setSizes(storedSizes(parseJson(readRaw(browserStorage(), KEY)))); }, []);
  const set = (part: Partial<Sizes>) => setSizes((now) => {
    const next = { ...now, ...part };
    writeRaw(browserStorage(), KEY, JSON.stringify(next));
    return next;
  });
  return { sizes, set };
}

const ARRANGEMENT_KEY = "arrangement.v1";

export function useArrangement() {
  const [arrangement, setArrangement] = useState<Arrangement>(() => storedArrangement(null));
  useEffect(() => { setArrangement(storedArrangement(readRaw(browserStorage(), ARRANGEMENT_KEY))); }, []);
  const choose = (a: Arrangement) => {
    setArrangement(a);
    writeRaw(browserStorage(), ARRANGEMENT_KEY, a.id);
  };
  return { arrangement, choose };
}

const PANELS_KEY = "panels.v1";

export function usePanels() {
  const [panels, setPanels] = useState<Panels>(() => storedPanels(null));
  useEffect(() => { setPanels(storedPanels(parseJson(readRaw(browserStorage(), PANELS_KEY)))); }, []);
  const toggle = (which: keyof Panels, open?: boolean) => setPanels((now) => {
    const next = { ...now, [which]: open ?? !now[which] };
    writeRaw(browserStorage(), PANELS_KEY, JSON.stringify(next));
    return next;
  });
  return { panels, toggle };
}

/* the pointer is captured, so the drag keeps going when it leaves the thin handle */
function useDrag(onMove: (e: PointerEvent, start: { x: number; y: number }) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (start.current) onMove(e.nativeEvent, start.current);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (!start.current) return;
      start.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
    },
  };
}

export function SideDivider({ side, room, left, onChange }: {
  side: number; room: () => number; left: boolean; onChange: (v: number) => void;
}) {
  const from = useRef(side);
  const drag = useDrag((e, s) => onChange(dragSide(from.current, s.x, e.clientX, room(), left)));
  return (
    <div className="divider" role="separator" tabIndex={0} aria-orientation="vertical"
         aria-label="Width of the moments panel" aria-valuenow={side} aria-valuemin={SIDE.min}
         aria-valuemax={sideMax(room())} aria-valuetext={`Moments panel ${side} pixels wide`}
         {...drag}
         onPointerDown={(e) => { from.current = side; drag.onPointerDown(e); }}
         onKeyDown={(e) => {
           const v = keyed(side, e.key, SIDE, left ? "ArrowRight" : "ArrowLeft", sideMax(room()));
           if (v === null) return;
           e.preventDefault();
           onChange(v);
         }} />
  );
}

export function TxDivider({ tx, column, left, onChange }: {
  tx: number; column: () => number; left: boolean; onChange: (v: number) => void;
}) {
  const from = useRef(tx);
  const drag = useDrag((e, s) => onChange(dragTx(from.current, s.x, e.clientX, column(), left)));
  return (
    <div className="divider tx-divider" role="separator" tabIndex={0} aria-orientation="vertical"
         aria-label="Width of the transcript" aria-valuenow={tx} aria-valuemin={TX.min}
         aria-valuemax={txMax(column())} aria-valuetext={`Transcript ${tx} pixels wide`}
         {...drag}
         onPointerDown={(e) => { from.current = tx; drag.onPointerDown(e); }}
         onKeyDown={(e) => {
           const v = keyed(tx, e.key, TX, left ? "ArrowRight" : "ArrowLeft", txMax(column()));
           if (v === null) return;
           e.preventDefault();
           onChange(v);
         }} />
  );
}

export function TimelineHandle({ tl, onChange }: { tl: number; onChange: (v: number) => void }) {
  const from = useRef(tl);
  const drag = useDrag((e, s) => onChange(dragTl(from.current, s.y, e.clientY)));
  return (
    <div className="vhandle tl-handle" role="separator" tabIndex={0} aria-orientation="horizontal"
         aria-label="Height of the timeline" aria-valuenow={tl} aria-valuemin={TL.min} aria-valuemax={TL.max}
         aria-valuetext={`Timeline ${tl} pixels tall`}
         {...drag}
         onPointerDown={(e) => { from.current = tl; drag.onPointerDown(e); }}
         onKeyDown={(e) => {
           const v = keyed(tl, e.key, TL, "ArrowUp");
           if (v === null) return;
           e.preventDefault();
           onChange(v);
         }}>
      <span aria-hidden="true" />
    </div>
  );
}

export function VideoHandle({ video, column, onChange }: {
  video: number; column: () => number; onChange: (v: number) => void;
}) {
  const from = useRef(video);
  const drag = useDrag((e, s) => onChange(dragVideo(from.current, s.y, e.clientY, column())));
  return (
    <div className="vhandle" role="separator" tabIndex={0} aria-orientation="horizontal"
         aria-label="Size of the player" aria-valuenow={video} aria-valuemin={VIDEO.min} aria-valuemax={VIDEO.max}
         aria-valuetext={`Player at ${video}% of the column`}
         {...drag}
         onPointerDown={(e) => { from.current = video; drag.onPointerDown(e); }}
         onKeyDown={(e) => {
           const v = keyed(video, e.key, VIDEO, "ArrowDown");
           if (v === null) return;
           e.preventDefault();
           onChange(v);
         }}>
      <span aria-hidden="true" />
    </div>
  );
}
