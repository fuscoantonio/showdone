"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { docketText, entries, inDocket, isText, PAGE, reviewAt, whereAt, type Bookmark, type Docket, type Entry, type Op } from "@/lib/bookmarks";
import { clock, length, parseClock } from "@/lib/time";
import { Frame, Toast, useSaid, useSearch } from "./Browse";
import { Confirm, Prompt } from "./Dialog";
import { Menu } from "./Menu";
import { act, useLast, useSaveError, useSlice } from "./stores";
import { Arrow, Check, Close, Copy, FindField, Play, Plus } from "./Icons";

/* One docket: its clips in show order, each with this show's note and,
   if trimmed for the show, its own bounds. Editing here never changes the
   bookmark itself, which other dockets may use. */
export function DocketBoard({ docketKey }: { docketKey: string }) {
  const state = useSlice({ docket: docketKey });
  const saveError = useSaveError();
  const router = useRouter();
  const [said, setSaid] = useSaid();
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState<"rename" | "delete" | "add" | null>(null);
  const cancel = useCallback(() => setAsking(null), []);
  if (!state) return <main className="saved dk-page" />;
  const d = state.dockets.find((x) => x.key === docketKey);
  if (!d) {
    return (
      <main className="saved dk-page">
        <p className="empty">This docket is not here: it may have been deleted. <Link href="/dockets">All dockets</Link></p>
      </main>
    );
  }
  const list = entries(state, d);
  const n = list.length;
  const videos = new Set(list.map((c) => c.external_id)).size;
  /* a document's clips are passages: they take no time */
  const total = list.reduce((s, c) => s + (isText(c) ? 0 : Math.max(0, c.end - c.start)), 0);
  const move = (key: string, step: -1 | 1) => {
    const keys = list.map((c) => c.key);
    const at = keys.indexOf(key), to = at + step;
    if (at < 0 || to < 0 || to >= keys.length) return;
    [keys[at], keys[to]] = [keys[to], keys[at]];
    act({ op: "docket.order", docket: d.key, keys });
  };

  async function copy() {
    try {
      await navigator.clipboard.writeText(docketText(state!, d!));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setSaid("This browser would not copy.");
    }
  }

  return (
    <main className="saved dk-page">
      <div className="head">
        <div className="head-text">
          <nav aria-label="Breadcrumb" className="crumbs"><Link href="/dockets">Dockets</Link></nav>
          <h1 className="title big">{d.title || "Untitled docket"}</h1>
          <div className="meta">
            <span>{n} {n === 1 ? "clip" : "clips"}</span>
            <span className="mono">{clock(total)} in all</span>
            <span>from {videos} media</span>
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn-primary" onClick={copy} disabled={!n}>{copied ? <><Check />Copied</> : <><Copy />Copy as text</>}</button>
          <Menu label={`Actions for ${d.title || "this docket"}`} items={[
            { label: "Rename", onSelect: () => setAsking("rename") },
            { label: "Delete docket", danger: true, onSelect: () => setAsking("delete") },
          ]} />
        </div>
      </div>
      <Toast said={said} error={saveError} />
      <ol aria-label="Clips in order" className="clips">
        {list.map((c, i) => (
          <EntryRow key={c.key} clip={c} n={i + 1} first={i === 0} last={i === n - 1} showVideo={videos > 1} docket={d.key}
                    onMove={(step) => move(c.key, step)}
                    onRemove={() => act({ op: "docket.remove", docket: d.key, key: c.key })}
                    onBounds={(s, e) => act({ op: "entry.span", docket: d.key, key: c.key, start: s, end: e })}
                    onNote={(note) => act({ op: "entry.note", docket: d.key, key: c.key, note })} />
        ))}
        {n === 0 && (
          <li><p className="empty">No clips yet. Add them from your bookmarks, or from a bookmark's ✓ menu in review.</p></li>
        )}
        <li>
          <button type="button" className="add-more" onClick={() => setAsking("add")}>
            <Plus size={14} />
            Add from bookmarks
          </button>
        </li>
      </ol>
      {asking === "add" && <AddFromBookmarks docket={d} onClose={cancel} />}
      {asking === "rename" && (
        <Prompt title="Rename docket" label="Name" initial={d.title} confirm="Rename" onCancel={cancel}
                onConfirm={(title) => { act({ op: "docket.rename", key: d.key, title }); setAsking(null); }} />
      )}
      {asking === "delete" && (
        <Confirm title={`Delete ${d.title || "this docket"}?`} danger confirm="Delete docket" onCancel={cancel}
                 body="Only the docket goes. Every bookmark in it stays in Bookmarks."
                 onConfirm={() => { act({ op: "docket.delete", key: d.key }); router.push("/dockets"); }} />
      )}
    </main>
  );
}

function EntryRow({ clip, n, first, last, showVideo, docket, onMove, onRemove, onBounds, onNote }: {
  clip: Bookmark & { entry: Entry }; n: number; first: boolean; last: boolean; showVideo: boolean; docket: string;
  onMove: (step: -1 | 1) => void; onRemove: () => void;
  onBounds: (start: number, end: number) => void; onNote: (note: string) => void;
}) {
  const [from, setFrom] = useState(clock(clip.start));
  const [to, setTo] = useState(clock(clip.end));
  const [bad, setBad] = useState(false);
  // another tab, or Adjust on Review, can move the clip under this row
  useEffect(() => { setFrom(clock(clip.start)); setTo(clock(clip.end)); setBad(false); }, [clip.start, clip.end]);

  function apply() {
    const s = parseClock(from), e = parseClock(to);
    if (s === null || e === null || e <= s) { setBad(true); return; }
    setBad(false);
    if (s !== Math.floor(clip.start) || e !== Math.floor(clip.end)) onBounds(s, e);
  }
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") apply(); };

  /* Reordering can move this row's element, which loses focus: put it back on
     the arrow just pressed (or the other one, if this one is now disabled).
     After React has drawn the new order, not on a timer: a timer ran first
     and focused a button about to be disabled. */
  const up = useRef<HTMLButtonElement>(null), down = useRef<HTMLButtonElement>(null);
  const moved = useRef<-1 | 1 | 0>(0);
  function move(step: -1 | 1) {
    moved.current = step;
    onMove(step);
  }
  useEffect(() => {
    const step = moved.current;
    if (!step) return;
    moved.current = 0;
    const pressed = step === -1 ? up.current : down.current;
    const other = step === -1 ? down.current : up.current;
    (pressed && !pressed.disabled ? pressed : other)?.focus();
  }, [n]);
  const watch = reviewAt(clip);
  const text = isText(clip);

  return (
    <li className="clip">
      <div className="clip-n">
        <b aria-hidden="true">{n}</b>
        <button ref={up} type="button" className="icon-btn" aria-label={`Move clip ${n} up`} disabled={first} onClick={() => move(-1)}>
          <Arrow up />
        </button>
        <button ref={down} type="button" className="icon-btn" aria-label={`Move clip ${n} down`} disabled={last} onClick={() => move(1)}>
          <Arrow up={false} />
        </button>
      </div>
      <Link href={watch} className="clip-thumb" aria-label={text ? `Read clip ${n}` : `Play clip ${n}`}>
        <Frame externalId={clip.external_id} start={clip.start} href={clip.href} page={clip.place?.page} />
        {!text && <span className="clip-play"><Play fill="#EDEEF0" /></span>}
      </Link>
      <div className="clip-body">
        <div className="clip-meta">
          <span className="trait">
            <i style={{ background: clip.trait?.color ?? "#A9AEB6" }} />
            {clip.trait?.short ?? (clip.kind === "custom" ? "Range" : clip.kind === "passage" ? "Passage" : "Transcript line")}
          </span>
          {text ? <span className="mono">{whereAt(clip)}</span> : <>
            <label>In
              <input className="tc" value={from} aria-invalid={bad} onChange={(e) => setFrom(e.target.value)} onBlur={apply} onKeyDown={enter} />
            </label>
            <label>Out
              <input className="tc" value={to} aria-invalid={bad} onChange={(e) => setTo(e.target.value)} onBlur={apply} onKeyDown={enter} />
            </label>
            <span className="mono muted">{length(clip.end - clip.start)}</span>
            <span role="status" style={{ color: "#C9CDD3" }}>{bad ? "Use m:ss or h:mm:ss, with Out after In." : ""}</span>
          </>}
        </div>
        <span className="clip-quote">“{clip.quote}”{clip.who && <span className="by"> · {clip.who}</span>}</span>
        {clip.note.trim() && <span className="clip-note">{clip.note}</span>}
        {showVideo && <span className="clip-from">From <Link href={watch}>{clip.title}</Link></span>}
        <label className="note-field">
          <span>Note</span>
          <input placeholder="Add a note" value={clip.entry.note} onChange={(e) => onNote(e.target.value)} />
        </label>
      </div>
      <div className="clip-end">
        <button type="button" className="icon-btn" aria-label={`Take clip ${n} out of this docket`} onClick={onRemove}><Close /></button>
      </div>
    </li>
  );
}

/* The newest bookmarks not in this docket yet, by recording, to tick and add;
   a search finds older ones. */
function AddFromBookmarks({ docket, onClose }: { docket: Docket; onClose: () => void }) {
  const { typed, setTyped, q, limit, setLimit } = useSearch(PAGE);
  const found = useLast(useSlice({ q, limit }));
  const left = (found?.bookmarks ?? []).filter((b) => !inDocket(docket, b.key));
  const [picked, setPicked] = useState<Map<string, Bookmark>>(new Map());
  const ids = [...new Set(left.map((b) => b.external_id))];
  const more = found ? (found.matched ?? 0) - found.bookmarks.length : 0;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-labelledby="add-h">
        <h2 id="add-h">Add from bookmarks</h2>
        <FindField value={typed} onChange={setTyped} placeholder="Search bookmarks" label="Search bookmarks to add" />
        {found && !left.length && !more && (
          <p className="dialog-body">{q ? "No bookmark outside this docket has those words." : "Every bookmark is already in this docket. The + in review bookmarks more."}</p>
        )}
        <div className="add-list">
          {ids.map((ext) => (
            <section key={ext}>
              <h3 className="add-rec">{left.find((b) => b.external_id === ext)?.title ?? ext}</h3>
              {left.filter((b) => b.external_id === ext).sort((a, b) => a.start - b.start).map((b) => (
                <label key={b.key} className="add-item">
                  <input type="checkbox" checked={picked.has(b.key)}
                         onChange={() => setPicked((p) => { const nx = new Map(p); if (nx.has(b.key)) nx.delete(b.key); else nx.set(b.key, b); return nx; })} />
                  <span className="mono">{whereAt(b)}</span>
                  <span className="add-quote">{b.trait?.short ? `${b.trait.short}: ` : ""}“{b.quote}”</span>
                </label>
              ))}
            </section>
          ))}
          {more > 0 && (
            <button type="button" className="btn-text" onClick={() => setLimit((n) => n + PAGE)}>Show older bookmarks ({more} more)</button>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={!picked.size}
                  onClick={() => {
                    act([...picked.values()].map((b): Op => ({ op: "docket.add", docket: docket.key, title: docket.title, bookmark: b })));
                    onClose();
                  }}>Add {picked.size || ""}</button>
        </div>
      </div>
    </div>
  );
}
