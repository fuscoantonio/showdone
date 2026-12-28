"use client";

import { useEffect, useRef, useState } from "react";
import type { DocketSummary } from "@/lib/bookmarks";
import { useDockets, useLast } from "./stores";

/* How many dockets a picker shows at most. People keep making new ones, so there
   are hundreds: the picker searches them, and never lists them all. */
const SHOWN = 6;

export type Place = { top?: number; bottom?: number; right: number };

/* where a floating picker goes, from the button that opened it: below, or above when the room below is short */
export function placeBy(el: HTMLElement | null, height = 360): Place {
  const r = el?.getBoundingClientRect();
  if (!r) return { right: 8 };
  const right = Math.max(8, window.innerWidth - r.right);
  return window.innerHeight - r.bottom < height && r.top > window.innerHeight - r.bottom
    ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right };
}

type Item = { key: string; title: string };

/* A floating picker of dockets: the ones already holding the thing (ticked),
   then the most recently changed, or those matching what is typed. What is
   typed can also name a new one. It closes on a click outside, Escape, or a
   scroll that would leave it behind. */
export function DocketPicker({ label, head, place, holding, onToggle, onCreate, onClose, anchor, children }: {
  label: string; head: React.ReactNode; place: Place;
  /* the dockets the thing is in; none for a bulk add */
  holding?: Item[];
  onToggle: (d: Item, on: boolean) => void;
  onCreate: (title: string) => void;
  onClose: () => void;
  anchor: React.RefObject<HTMLElement | null>;
  children?: React.ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(typed), 150);
    return () => clearTimeout(t);
  }, [typed]);
  const list = useLast(useDockets(q, SHOWN + (holding?.length ?? 0)));
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { onClose(); anchor.current?.focus(); } };
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", scroll, true);
    };
  }, [onClose, anchor]);

  const term = typed.trim();
  const inIt = new Set((holding ?? []).map((d) => d.key));
  /* what it is in comes first while nothing is typed; a search shows only what matches */
  const ticked = term ? [] : holding ?? [];
  const found: DocketSummary[] = (list?.dockets ?? []).filter((d) => term || !inIt.has(d.key));
  const rows: Item[] = [...ticked, ...found].slice(0, Math.max(SHOWN, ticked.length));
  const exact = rows.some((d) => d.title.trim().toLowerCase() === term.toLowerCase());
  /* an empty search matches every docket, the ticked ones too, so the rest are the ones not drawn */
  const more = list ? list.matched - rows.length : 0;

  function enter() {
    if (!term) return;
    const only = rows.length === 1 ? rows[0] : rows.find((d) => d.title.trim().toLowerCase() === term.toLowerCase());
    if (only) onToggle(only, !inIt.has(only.key));
    else onCreate(term);
    setTyped("");
  }

  return (
    <div ref={box} className="bm-menu" role="dialog" aria-label={label} style={place}>
      <div className="bm-head">{head}</div>
      <input ref={field} className="bm-find" value={typed} placeholder="Find or name a docket"
             aria-label="Find a docket, or name a new one" onChange={(e) => setTyped(e.target.value)}
             onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enter(); } }} />
      <div className="bm-rows" role="group" aria-label="Dockets">
        {rows.map((d) => {
          const on = inIt.has(d.key);
          return (
            <label key={d.key} className="bm-item">
              <input type="checkbox" checked={on} onChange={() => onToggle(d, !on)} />
              <span className="bm-title">{d.title || "Untitled docket"}</span>
            </label>
          );
        })}
        {list && !rows.length && <p className="bm-none">{term ? "No docket has that name." : "No dockets yet."}</p>}
        {more > 0 && !term && <p className="bm-none">{more} more: type to find one.</p>}
        {more > 0 && term && <p className="bm-none">{more} more match: type more of the name.</p>}
      </div>
      {term && !exact && (
        <button type="button" className="bm-item bm-new" onClick={() => { onCreate(term); setTyped(""); }}>
          New docket “{term}”
        </button>
      )}
      {children}
    </div>
  );
}
