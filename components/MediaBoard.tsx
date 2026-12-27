"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { MediaRow } from "@/lib/api";
import { STATE_LABEL } from "@/lib/adding";
import { kindName as KIND, lengthLabel, SORTS, STATE_NAME, STATES, thumbOf } from "@/lib/library";
import { LayoutToggle, Toast, useLayout, useSaid } from "./Browse";
import { BookmarkCount } from "./BookmarkCount";
import { Confirm } from "./Dialog";
import { CollectionMenu, MediaMenu } from "./LibraryActions";
import { FindField, Plus, SelectIcon } from "./Icons";

export type TraitTally = { slug: string; short: string; name: string; color: string; n: number }[];
type Collection = { id: number; title: string; count: number };

const LAYOUT_KEY = "media.view";

/* A collection's media laid out like the bookmarks: search, state, kind
   and order on the left, kept in the address so a view can be shared; a grid
   or a list, a page at a time; a ⋯ each; Select to move or delete several. */
export function MediaBoard({ title, coll, media, tallies, total, matched, counts, kinds, collections, writable }: {
  title: string; coll: Collection | null; media: MediaRow[]; tallies: Record<string, TraitTally | null>;
  total: number; matched: number; counts: Record<string, number>; kinds: string[];
  collections: Collection[]; writable: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const set = useCallback((key: string, value: string) => {
    const p = new URLSearchParams(sp.toString());
    if (value) p.set(key, value); else p.delete(key);
    if (key !== "n") p.delete("n");
    router.replace(p.size ? `${path}?${p}` : path, { scroll: false });
  }, [router, path, sp]);
  const [q, setQ] = useState(sp.get("q") ?? "");
  useEffect(() => {
    if (q === (sp.get("q") ?? "")) return;
    const t = setTimeout(() => set("q", q.trim()), 300);
    return () => clearTimeout(t);
  }, [q, sp, set]);
  const state = sp.get("state") ?? "";
  const kind = sp.get("kind") ?? "";
  const sort = sp.get("sort") ?? "newest";

  const [layout, choose] = useLayout(LAYOUT_KEY);
  const [said, setSaid] = useSaid();
  const [error, setError] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const [asking, setAsking] = useState<"move" | "delete" | null>(null);
  const cancel = useCallback(() => setAsking(null), []);
  const [busy, setBusy] = useState(false);
  const chosen = media.filter((m) => picked.has(m.external_id));

  /* one request each, in turn: the service has no batch for these */
  async function each(run: (m: MediaRow) => Promise<Response | null>, done: string) {
    setBusy(true);
    setError("");
    let ok = 0;
    for (const m of chosen) if ((await run(m))?.ok) ok += 1;
    setBusy(false);
    setAsking(null);
    if (ok < chosen.length) setError(`${chosen.length - ok} of ${chosen.length} could not be changed. Try them again in a moment.`);
    else setSaid(done);
    stopSelecting();
    router.refresh();
  }
  const move = (to: number | null, where: string) => each(
    (m) => fetch(`/api/media/${encodeURIComponent(m.external_id)}`, { method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ collection_id: to }) }).catch(() => null),
    `Moved ${chosen.length} to ${where}.`);
  const drop = () => each((m) => fetch(`/api/media/${encodeURIComponent(m.external_id)}`, { method: "DELETE" }).catch(() => null),
    `Deleted ${chosen.length}.`);

  return (
    <main className="bm-page">
      <aside className="bm-rail" aria-label="Find and narrow">
        <Link href="/" className="crumb">← Library</Link>
        <FindField value={q} onChange={setQ} placeholder="Find by name" label="Find by name" />
        <fieldset className="rail-group">
          <legend>State</legend>
          {["", ...STATES].map((s) => (
            <label key={s || "all"} className="rail-item">
              <input type="radio" name="media-state" checked={state === s} onChange={() => set("state", s)} />
              {s && <i className={`dot ${s}`} />}
              <span className="rail-name">{s ? STATE_NAME[s] : "All"}</span>
              <span className="rail-n">{s ? counts[s] ?? 0 : total}</span>
            </label>
          ))}
        </fieldset>
        {kinds.length > 1 && (
          <fieldset className="rail-group">
            <legend>Kind</legend>
            {["", ...kinds].map((k) => (
              <label key={k || "any"} className="rail-item">
                <input type="radio" name="media-kind" checked={kind === k} onChange={() => set("kind", k)} />
                <span className="rail-name">{k ? KIND(k) : "Every kind"}</span>
              </label>
            ))}
          </fieldset>
        )}
        <fieldset className="rail-group">
          <legend>Order</legend>
          {Object.entries(SORTS).map(([k, v]) => (
            <label key={k} className="rail-item">
              <input type="radio" name="media-sort" checked={sort === k} onChange={() => set("sort", k === "newest" ? "" : k)} />
              <span className="rail-name">{v}</span>
            </label>
          ))}
        </fieldset>
      </aside>

      <section className="bm-main" aria-label={title}>
        <div className="bm-head">
          <div>
            <h1 className="title big">{title}</h1>
            <div className="meta"><span>{matched === total ? `${total} media` : `${matched} of ${total} media`}</span></div>
          </div>
          {selecting ? (
            <div className="actions" role="group" aria-label="Selected media">
              <span className="pick-count">{picked.size} selected</span>
              <button type="button" className="btn-text" onClick={() => setPicked(new Set(media.map((m) => m.external_id)))}>Select all {media.length} shown</button>
              <button type="button" className="btn-small edge" disabled={!picked.size} onClick={() => setAsking("move")}>Move to…</button>
              <button type="button" className="btn-small edge danger" disabled={!picked.size} onClick={() => setAsking("delete")}>Delete</button>
              <button type="button" className="icon-btn edge" aria-pressed="true" aria-label="Done" data-tip="Done selecting" onClick={stopSelecting}><SelectIcon /></button>
            </div>
          ) : (
            <div className="actions">
              <LayoutToggle layout={layout} onChoose={choose} />
              {writable && <button type="button" className="icon-btn edge" disabled={!media.length} aria-label="Select" data-tip="Select several"
                                   onClick={() => setSelecting(true)}><SelectIcon /></button>}
              {writable && <Link href={coll ? `/add?collection=${coll.id}` : "/add"} className="btn-primary"><Plus />Add media{coll ? " here" : ""}</Link>}
              {coll && <CollectionMenu id={coll.id} title={coll.title} count={coll.count} />}
            </div>
          )}
        </div>
        {!media.length && <p className="empty">{total ? "Nothing here matches." : "This collection is empty. Add media to it."}</p>}
        <ol className={layout === "grid" ? "bm-grid" : "bm-list"} aria-label="Media">
          {media.map((m) => (
            <MediaItem key={m.external_id} m={m} tally={tallies[m.external_id] ?? null} writable={writable} selecting={selecting}
                       picked={picked.has(m.external_id)} where={coll ? null : collections.find((c) => c.id === m.collection_id)?.title ?? null}
                       onPick={() => setPicked((p) => { const n = new Set(p); if (n.has(m.external_id)) n.delete(m.external_id); else n.add(m.external_id); return n; })} />
          ))}
        </ol>
        {matched > media.length && (
          <button type="button" className="add-more show-more" onClick={() => set("n", String(media.length + 60))}>
            Show {Math.min(60, matched - media.length)} more ({matched - media.length} not shown)
          </button>
        )}
      </section>

      <Toast said={said} error={error} />
      {asking === "move" && (
        <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="move-h">
            <h2 id="move-h">Move {chosen.length} to</h2>
            <div className="add-list">
              {collections.filter((c) => c.id !== coll?.id).map((c) => (
                <button key={c.id} type="button" className="bm-item" disabled={busy} onClick={() => void move(c.id, c.title)}>{c.title}</button>
              ))}
              <button type="button" className="bm-item" disabled={busy} onClick={() => void move(null, "Unfiled")}>Unfiled</button>
            </div>
            <div className="dialog-actions"><button type="button" className="btn-secondary" onClick={cancel}>Cancel</button></div>
          </div>
        </div>
      )}
      {asking === "delete" && (
        <Confirm title={`Delete ${chosen.length} media?`} danger busy={busy} confirm="Delete" onCancel={cancel}
                 body="Their files, transcripts, moments and everything made from them are deleted. This cannot be undone."
                 onConfirm={() => void drop()} />
      )}
    </main>
  );
}

function MediaItem({ m, tally, writable, selecting, picked, where, onPick }: {
  m: MediaRow; tally: TraitTally | null; writable: boolean; selecting: boolean; picked: boolean; where: string | null; onPick: () => void;
}) {
  const reviewable = m.state === "processed" || m.state === "processing";
  const name = m.title || m.external_id;
  /* a cover that will not load leaves the kind's placeholder, not a broken image */
  const [thumb, setThumb] = useState(thumbOf(m));
  const href = `/v/${encodeURIComponent(m.external_id)}`;
  const sub = [KIND(m.kind), lengthLabel(m.kind, m.extent), m.origin === "upload" ? "uploaded" : "from a link"].filter(Boolean);
  if (where) sub.push(`in ${where}`);
  const frame = (
    <>
      {thumb ? <img className="bm-img" src={thumb} alt="" loading="lazy" onError={() => setThumb(null)} /> : <span className="bm-empty">{KIND(m.kind)}</span>}
      <span className={`chip-state on-frame ${m.state}`}>{STATE_LABEL[m.state]}</span>
    </>
  );
  return (
    <li className={`bm-item-row media-item${picked ? " picked" : ""}`}>
      {selecting && <input type="checkbox" className="pick" checked={picked} onChange={onPick} aria-label={`Select ${name}`} />}
      {reviewable ? <Link href={href} className="bm-frame" aria-label={`Review ${name}`} tabIndex={-1}>{frame}</Link>
        : <span className="bm-frame">{frame}</span>}
      <div className="bm-body">
        {reviewable ? <Link href={href} className="dk-title mtitle">{name}</Link> : <span className="dk-title mtitle">{name}</span>}
        <span className="bm-note">
          {sub.join(" · ")}
          {m.failed.length > 0 && ` · ${m.failed.length} step${m.failed.length === 1 ? "" : "s"} failed`}
          <BookmarkCount externalId={m.external_id} />
        </span>
        {tally && (
          <span className="tallies" aria-label="Moments by trait">
            {tally.length ? tally.map((t) => (
              <span key={t.slug} className="tally" data-tip={`${t.n} ${t.n === 1 ? "moment" : "moments"} of ${t.name}`}>
                <i style={{ background: t.color }} />{t.short} <b>{t.n}</b>
              </span>
            )) : <span className="tally none">No moments</span>}
          </span>
        )}
      </div>
      {writable && !selecting && <span className="bm-menu-at"><MediaMenu externalId={m.external_id} title={name} reviewable={reviewable} /></span>}
    </li>
  );
}
