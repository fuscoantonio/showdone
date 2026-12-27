"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { bookmarkUrl, docketsOf, inDocket, isText, newKey, PAGE, reviewAt, whereAt, type Bookmark, type Op, type Search } from "@/lib/bookmarks";
import { clock, length } from "@/lib/time";
import { Confirm } from "./Dialog";
import { DocketPicker, placeBy, type Place } from "./DocketPicker";
import { Menu } from "./Menu";
import { act, useLast, useSaveError, useSlice } from "./stores";
import { Frame, LayoutToggle, Toast, useLayout, useSaid, useSearch } from "./Browse";
import { Check, Copy, FindField, Play, Plus, SelectIcon } from "./Icons";

const KIND: Record<Bookmark["kind"], string> = { moment: "Moment", line: "Transcript line", custom: "Range",
  finding: "Finding", passage: "Passage" };
/* a new key: the grid became the default, and a list kept under the old one was never chosen */
const LAYOUT_KEY = "bookmarks.view";
type Picking = { place: Place; items: Bookmark[]; holding?: { key: string; title: string }[] };

/* The newest bookmarks across the whole window: filters on the left,
   the bookmarks by recording on the right, as compact rows or a grid. Each
   has its own ⋯ menu; ticking several is a mode, entered with Select. */
export function BookmarksBoard() {
  const { typed, setTyped, q, limit, setLimit } = useSearch(PAGE);
  const [traits, setTraits] = useState<string[]>([]);
  const [loose, setLoose] = useState(false);
  const search: Search = { q, limit, ...(traits.length ? { traits } : {}), ...(loose ? { loose } : {}) };
  /* the last page stays drawn while a search, a filter or "Show more" reads the next */
  const state = useLast(useSlice(search));
  const saveError = useSaveError();
  const [said, setSaid] = useSaid();
  const [layout, choose] = useLayout(LAYOUT_KEY);

  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setPicked((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };

  const [picking, setPicking] = useState<Picking | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const closePicker = useCallback(() => setPicking(null), []);
  const [removing, setRemoving] = useState<Bookmark[] | null>(null);
  const cancelRemove = useCallback(() => setRemoving(null), []);
  const adder = useRef<HTMLButtonElement>(null);

  const all = state?.bookmarks ?? [];
  const chosen = all.filter((b) => picked.has(b.key));
  /* newest first from the server: a recording's place is that of its newest bookmark */
  const groups = [...new Set(all.map((b) => b.external_id))].map((ext) => ({
    ext, title: all.find((b) => b.external_id === ext)?.title ?? ext,
    bookmarks: all.filter((b) => b.external_id === ext).sort((a, b) => a.start - b.start),
  }));
  const matched = state?.matched ?? 0;
  const filtered = traits.length > 0 || loose;

  function pick(el: HTMLElement, items: Bookmark[], holding?: Picking["holding"]) {
    anchor.current = el;
    setPicking({ place: placeBy(el), items, holding });
  }
  function addTo(docket: string, title: string, create: boolean, items: Bookmark[]) {
    const d = state?.dockets.find((x) => x.key === docket);
    const ops: Op[] = create ? [{ op: "docket.create", key: docket, title }] : [];
    for (const b of items) if (!inDocket(d, b.key)) ops.push({ op: "docket.add", docket, title, bookmark: b });
    act(ops);
    setSaid(`Added ${items.length === 1 ? "it" : items.length} to ${title || "the docket"}.`);
  }
  function remove(items: Bookmark[]) {
    if (state && items.some((b) => docketsOf(state, b.key).length)) setRemoving(items);
    else drop(items);
  }
  function drop(items: Bookmark[]) {
    act(items.map((b): Op => ({ op: "unsave", key: b.key })));
    setPicked((p) => { const n = new Set(p); items.forEach((b) => n.delete(b.key)); return n; });
    setRemoving(null);
  }
  /* true when it landed: the button that asked turns to a tick for a moment, nothing moves */
  async function copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      setSaid("This browser would not copy.");
      return false;
    }
  }
  const [copiedAll, setCopiedAll] = useState(false);
  const asText = () => groups.map((g) => [g.title, ...g.bookmarks.map((b) =>
    `${whereAt(b)}  "${b.quote.replace(/\s+/g, " ").trim()}"${b.note.trim() ? `  (${b.note.trim()})` : ""}`)].join("\n")).join("\n\n");

  const facetTraits = state?.facets?.traits ?? [];
  const flip = (short: string) => { setTraits((t) => (t.includes(short) ? t.filter((x) => x !== short) : [...t, short])); setLimit(PAGE); };

  return (
    <main className="bm-page">
      <aside className="bm-rail" aria-label="Filters">
        <FindField value={typed} onChange={setTyped} placeholder="Search bookmarks" label="Search bookmarks: words said, notes, titles" />
        <fieldset className="rail-group">
          <legend>Trait</legend>
          {facetTraits.map((t) => (
            <label key={t.short} className="rail-item">
              <input type="checkbox" checked={traits.includes(t.short)} onChange={() => flip(t.short)} />
              <i style={{ background: t.color ?? "#A9AEB6" }} />
              <span className="rail-name">{t.short || "No trait"}</span>
              <span className="rail-n">{t.n}</span>
            </label>
          ))}
          {state && !facetTraits.length && <p className="rail-none">Nothing to filter yet.</p>}
        </fieldset>
        <fieldset className="rail-group">
          <legend>Dockets</legend>
          <label className="rail-item">
            <input type="checkbox" checked={loose} onChange={() => { setLoose(!loose); setLimit(PAGE); }} />
            <span className="rail-name">Not in a docket yet</span>
            <span className="rail-n">{state?.facets?.loose ?? ""}</span>
          </label>
        </fieldset>
        {filtered && <button type="button" className="btn-text" onClick={() => { setTraits([]); setLoose(false); }}>Clear filters</button>}
      </aside>

      <section className="bm-main" aria-label="Bookmarks">
        <div className="bm-head">
          <div>
            <h1 className="title big">Bookmarks</h1>
            <div className="meta">
              {state && <span>{q || filtered ? `${matched} of ${state.total}` : state.total} {state.total === 1 ? "bookmark" : "bookmarks"}</span>}
              {state && <span>from {state.recordings ?? 0} media</span>}
            </div>
          </div>
          {/* Select turns this row into the selection's controls, so nothing below moves */}
          {selecting ? (
            <div className="actions" role="group" aria-label="Selected bookmarks">
              <span className="pick-count">{picked.size} selected</span>
              <button type="button" className="btn-text" onClick={() => setPicked(new Set(all.map((b) => b.key)))}>Select all {all.length} shown</button>
              <button ref={adder} type="button" className="btn-small edge" disabled={!picked.size} aria-haspopup="dialog"
                      onClick={() => adder.current && pick(adder.current, chosen)}><Plus size={14} />Add to docket…</button>
              <button type="button" className="btn-small edge danger" disabled={!picked.size} onClick={() => remove(chosen)}>Remove</button>
              <button type="button" className="icon-btn edge" aria-pressed="true" aria-label="Done" data-tip="Done selecting" onClick={stopSelecting}><SelectIcon /></button>
            </div>
          ) : (
            <div className="actions">
              <LayoutToggle layout={layout} onChoose={choose} />
              <button type="button" className="icon-btn edge" disabled={!all.length} aria-label="Copy as text" data-tip={copiedAll ? "Copied" : "Copy the bookmarks shown, as text"}
                      onClick={async () => { if (await copy(asText())) { setCopiedAll(true); setTimeout(() => setCopiedAll(false), 1500); } }}>
                {copiedAll ? <Check /> : <Copy />}
              </button>
              <button type="button" className="icon-btn edge" disabled={!all.length} aria-label="Select" data-tip="Select several"
                      onClick={() => setSelecting(true)}><SelectIcon /></button>
            </div>
          )}
        </div>

        {state && !all.length && (
          <p className="empty">{q || filtered ? "No bookmark matches these filters." : "No bookmarks yet. The + on a moment, or on a line of a transcript, bookmarks it."}</p>
        )}
        {groups.map((g) => (
          <section key={g.ext} className="saved-group" aria-label={g.title}>
            <h2 className="h2"><Link href={`/v/${encodeURIComponent(g.ext)}`}>{g.title}</Link></h2>
            <ol className={layout === "grid" ? "bm-grid" : "bm-list"}>
              {g.bookmarks.map((b) => {
                const dockets = state ? docketsOf(state, b.key) : [];
                return (
                  <BookmarkItem key={b.key} b={b} dockets={dockets} selecting={selecting} picked={picked.has(b.key)} onPick={() => toggle(b.key)}
                                onAdd={(el) => pick(el, [b], dockets.map((d) => ({ key: d.key, title: d.title })))}
                                onCopy={() => copy(bookmarkUrl(b))}
                                onRemove={() => remove([b])} />
                );
              })}
            </ol>
          </section>
        ))}
        {state && matched > all.length && (
          <button type="button" className="add-more show-more" onClick={() => setLimit((n) => n + PAGE)}>
            Show {Math.min(PAGE, matched - all.length)} more ({matched - all.length} not shown)
          </button>
        )}
      </section>

      {/* floats over the page, so nothing below it moves when it comes and goes */}
      <Toast said={said} error={saveError} />
      {picking && (
        <DocketPicker label={picking.items.length === 1 ? "Dockets for this bookmark" : "Add the selected to a docket"}
                      place={picking.place} anchor={anchor} onClose={closePicker} holding={picking.holding}
                      head={picking.items.length === 1 ? "Add it to a docket" : `Add ${picking.items.length} to a docket`}
                      onToggle={(d, on) => {
                        if (on) addTo(d.key, d.title, false, picking.items);
                        else act(picking.items.map((b): Op => ({ op: "docket.remove", docket: d.key, key: b.key })));
                        if (picking.holding) setPicking({ ...picking, holding: on ? [...picking.holding, d] : picking.holding.filter((x) => x.key !== d.key) });
                        else setPicking(null);
                      }}
                      onCreate={(title) => { addTo(newKey("docket"), title, true, picking.items); setPicking(null); }} />
      )}
      {removing && state && (
        <Confirm title={removing.length === 1 ? "Remove this bookmark?" : `Remove ${removing.length} bookmarks?`} danger confirm="Remove" onCancel={cancelRemove}
                 body={removing.length === 1
                   ? `It is in ${docketsOf(state, removing[0].key).map((d) => d.title || "an untitled docket").join(", ")}, and leaves ${docketsOf(state, removing[0].key).length === 1 ? "it" : "them"} too.`
                   : "Some of them are in dockets, and leave those dockets too."}
                 onConfirm={() => drop(removing)} />
      )}
    </main>
  );
}

/* a bookmark in many dockets would push its row apart: the first few, and how many more */
const TAGS = 3;

function BookmarkItem({ b, dockets, selecting, picked, onPick, onAdd, onCopy, onRemove }: {
  b: Bookmark; dockets: { key: string; title: string }[]; selecting: boolean; picked: boolean; onPick: () => void;
  onAdd: (el: HTMLElement) => void; onCopy: () => Promise<boolean>; onRemove: () => void;
}) {
  const watch = reviewAt(b);
  const at = whereAt(b), text = isText(b);
  const menu = useRef<HTMLSpanElement>(null);
  const [copied, setCopied] = useState(false);
  return (
    <li className={`bm-item-row${picked ? " picked" : ""}`}>
      {selecting && (
        <input type="checkbox" className="pick" checked={picked} onChange={onPick} aria-label={`Select the bookmark at ${at}`} />
      )}
      <Link href={watch} className="bm-frame" aria-label={text ? `Read at ${at}` : `Play from ${at}`}>
        <Frame externalId={b.external_id} start={b.start} href={b.href} page={b.place?.page} />
        {!text && <span className="clip-play"><Play fill="#EDEEF0" /></span>}
      </Link>
      <div className="bm-body">
        <div className="clip-meta">
          <span className="trait"><i style={{ background: b.trait?.color ?? "#A9AEB6" }} />{b.trait?.short ?? KIND[b.kind]}</span>
          {text ? <span className="mono bm-range">{at}</span> : <>
            <span className="mono bm-range">{clock(b.start)}–{clock(b.end)}</span>
            <span className="mono muted">{length(b.end - b.start)}</span>
          </>}
          {dockets.length > 0 && (
            <span className="tags">
              {dockets.slice(0, TAGS).map((d) => <Link key={d.key} href={`/dockets/${encodeURIComponent(d.key)}`} className="dtag">{d.title || "Untitled docket"}</Link>)}
              {dockets.length > TAGS && (
                <span className="dtag more" data-tip={dockets.slice(TAGS).map((d) => d.title || "Untitled docket").join(", ")}>+{dockets.length - TAGS}</span>
              )}
            </span>
          )}
        </div>
        <span className="bm-quote" data-tip={b.quote.length > 140 ? b.quote : undefined}>“{b.quote}”{b.who && <span className="by"> · {b.who}</span>}</span>
        {b.note.trim() && <span className="bm-note">{b.note}</span>}
      </div>
      {!selecting && copied && <span className="bm-menu-at bm-copied" role="status" aria-label="Link copied" data-tip="Link copied"><Check /></span>}
      {!selecting && !copied && (
        <span className="bm-menu-at" ref={menu}>
          <Menu label={`Actions for the bookmark at ${at}`} items={[
            { label: "Add to docket…", onSelect: () => menu.current && onAdd(menu.current) },
            { label: text ? "Read in review" : "Play in review", href: watch },
            { label: `Copy link at ${at}`, onSelect: async () => { if (await onCopy()) { setCopied(true); setTimeout(() => setCopied(false), 1500); } } },
            { label: "Remove bookmark", danger: true, onSelect: onRemove },
          ]} />
        </span>
      )}
    </li>
  );
}
