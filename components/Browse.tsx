"use client";

import { useEffect, useState } from "react";
import { browserStorage, readRaw, writeRaw } from "@/lib/store";
import { GridIcon, ListIcon } from "./Icons";

/* What the Bookmarks and Dockets pages share: a grid or a list,
   remembered per page; the frame at a time; a message that floats. */

export type Layout = "grid" | "list";

/* the grid unless this browser chose the list for this page */
export function useLayout(key: string): [Layout, (l: Layout) => void] {
  const [layout, setLayout] = useState<Layout>("grid");
  useEffect(() => { if (readRaw(browserStorage(), key) === "list") setLayout("list"); }, [key]);
  return [layout, (l: Layout) => { setLayout(l); writeRaw(browserStorage(), key, l); }];
}

export function LayoutToggle({ layout, onChoose }: { layout: Layout; onChoose: (l: Layout) => void }) {
  return (
    <div className="seg icons" role="group" aria-label="Layout">
      <button type="button" aria-pressed={layout === "grid"} aria-label="Grid" data-tip="Grid" onClick={() => onChoose("grid")}><GridIcon /></button>
      <button type="button" aria-pressed={layout === "list"} aria-label="List" data-tip="List" onClick={() => onChoose("list")}><ListIcon /></button>
    </div>
  );
}

/* the stored frame nearest `start`, which the service picks, or for a document's
   bookmark the picture of its page; nothing where there is none */
export function Frame({ externalId, start, page }: { externalId: string; start: number; href?: string | null; page?: number | null }) {
  const [shown, setShown] = useState(true);
  const src = page ? `/api/page/${encodeURIComponent(externalId)}/${page}` : `/api/frame/${encodeURIComponent(externalId)}/${Math.floor(start)}`;
  return shown ? <img className={`bm-img${page ? " page" : ""}`} src={src} alt="" loading="lazy"
                      onError={() => setShown(false)} /> : null;
}

/* a message that floats: it never pushes the page down when it comes or goes; one that went right leaves by itself */
export function useSaid(): [string, (s: string) => void] {
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(""), 3000);
    return () => clearTimeout(t);
  }, [said]);
  return [said, setSaid];
}

/* What is typed in a search box, the search it settles on, and how many rows to
   show. Only a changed search goes back to the first page: a page just opened
   must not undo a quick "Show more". */
export function useSearch(page: number) {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(page);
  useEffect(() => {
    const next = typed.trim();
    if (next === q) return;
    const t = setTimeout(() => { setQ(next); setLimit(page); }, 200);
    return () => clearTimeout(t);
  }, [typed, q, page]);
  return { typed, setTyped, q, limit, setLimit };
}

export function Toast({ said, error }: { said: string; error: string }) {
  return <p className={`toast${error || said ? " on" : ""}${error ? " bad" : ""}`} role="status">{error || said}</p>;
}
