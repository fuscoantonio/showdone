"use client";

import { useEffect, useState } from "react";
import { interact, LOCKED, relock, SCROLL_KEYS, tick, type Follow } from "@/lib/follow";
import { direction, inView } from "@/lib/layout";

export function useFollow() {
  const [f, setF] = useState<Follow>(LOCKED);
  useEffect(() => {
    if (f.locked) return;
    const id = window.setInterval(() => setF((x) => tick(x, Date.now())), 1000);
    return () => window.clearInterval(id);
  }, [f.locked]);
  return { f, touch: () => setF(interact(Date.now())), lock: () => setF(relock()) };
}

/* A press on the container itself (its scrollbar) takes it over; a press on
   a line or a card is a choice, which relocks. Never the `scroll` event: the
   panel's own following fires that too. */
export function takeover(touch: () => void) {
  return {
    onWheel: touch,
    onTouchStart: touch,
    onPointerDown: (e: React.PointerEvent) => { if (e.target === e.currentTarget) touch(); },
    onKeyDown: (e: React.KeyboardEvent) => { if (SCROLL_KEYS.has(e.key)) touch(); },
  };
}

/* sets the pane's own scrollTop (it is the item's offset parent), never the page's */
export function keepInView(pane: HTMLElement | null, item: HTMLElement | null) {
  if (!pane || !item) return;
  const v = inView(item.offsetTop, item.offsetTop + item.offsetHeight, pane.scrollTop, pane.clientHeight);
  if (v !== null) pane.scrollTop = v;
}

export function whereIs(pane: HTMLElement | null, item: HTMLElement | null): "up" | "down" {
  return pane && item ? direction(item.offsetTop, pane.scrollTop) : "down";
}

/* inside a polite live region, so its appearing is announced */
export function BackTo({ label, dir, onBack }: { label: string | null; dir: "up" | "down"; onBack: () => void }) {
  return (
    <div className="back-slot" role="status">
      {label && (
        <button type="button" className="back-to" onClick={onBack}>
          <span aria-hidden="true">{dir === "up" ? "↑" : "↓"}</span> {label}
        </button>
      )}
    </div>
  );
}
