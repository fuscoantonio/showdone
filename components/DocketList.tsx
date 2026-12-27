"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { newKey, type DocketSort, type DocketSummary, type Op } from "@/lib/bookmarks";
import { clock } from "@/lib/time";
import { Frame, LayoutToggle, Toast, useLayout, useSaid, useSearch } from "./Browse";
import { Confirm, Prompt } from "./Dialog";
import { Menu } from "./Menu";
import { act, useDockets, useLast, useSaveError } from "./stores";
import { FindField, Plus, SelectIcon } from "./Icons";

const PAGE = 30;
const LAYOUT_KEY = "dockets.view";
const SORTS: { id: DocketSort; label: string }[] = [
  { id: "recent", label: "Recently changed" },
  { id: "created", label: "Newest" },
  { id: "name", label: "Name" },
];

/* Dockets laid out like the bookmarks: search and order on the left,
   a grid or a list on the right, a page at a time (a team makes
   hundreds), a ⋯ each, and Select for deleting several. */
export function DocketList() {
  const { typed, setTyped, q, limit, setLimit } = useSearch(PAGE);
  const [sort, setSort] = useState<DocketSort>("recent");
  const list = useLast(useDockets(q, limit, sort));
  const saveError = useSaveError();
  const [said, setSaid] = useSaid();
  const router = useRouter();
  const [layout, choose] = useLayout(LAYOUT_KEY);
  const [asking, setAsking] = useState<{ what: "new" } | { what: "rename"; d: DocketSummary } | { what: "delete"; ds: DocketSummary[] } | null>(null);
  const cancel = useCallback(() => setAsking(null), []);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const dockets = list?.dockets ?? [];
  const left = (list?.matched ?? 0) - dockets.length;

  function drop(ds: DocketSummary[]) {
    act(ds.map((d): Op => ({ op: "docket.delete", key: d.key })));
    setSaid(ds.length === 1 ? `Deleted ${ds[0].title || "the docket"}.` : `Deleted ${ds.length} dockets.`);
    setPicked(new Set());
    setAsking(null);
  }

  return (
    <main className="bm-page">
      <aside className="bm-rail" aria-label="Find and order">
        <FindField value={typed} onChange={setTyped} placeholder="Find a docket" label="Find a docket by its name" />
        <fieldset className="rail-group">
          <legend>Order</legend>
          {SORTS.map((s) => (
            <label key={s.id} className="rail-item">
              <input type="radio" name="docket-sort" checked={sort === s.id} onChange={() => { setSort(s.id); setLimit(PAGE); }} />
              <span className="rail-name">{s.label}</span>
            </label>
          ))}
        </fieldset>
      </aside>

      <section className="bm-main" aria-label="Dockets">
        <div className="bm-head">
          <div>
            <h1 className="title big">Dockets</h1>
            <div className="meta">
              {list && <span>{q ? `${list.matched} found` : `${list.matched} ${list.matched === 1 ? "docket" : "dockets"}`}</span>}
              <span>lists of bookmarks, in the order you want them</span>
            </div>
          </div>
          {selecting ? (
            <div className="actions" role="group" aria-label="Selected dockets">
              <span className="pick-count">{picked.size} selected</span>
              <button type="button" className="btn-text" onClick={() => setPicked(new Set(dockets.map((d) => d.key)))}>Select all {dockets.length} shown</button>
              <button type="button" className="btn-small edge danger" disabled={!picked.size}
                      onClick={() => setAsking({ what: "delete", ds: dockets.filter((d) => picked.has(d.key)) })}>Delete</button>
              <button type="button" className="icon-btn edge" aria-pressed="true" aria-label="Done" data-tip="Done selecting" onClick={stopSelecting}><SelectIcon /></button>
            </div>
          ) : (
            <div className="actions">
              <LayoutToggle layout={layout} onChoose={choose} />
              <button type="button" className="icon-btn edge" disabled={!dockets.length} aria-label="Select" data-tip="Select several"
                      onClick={() => setSelecting(true)}><SelectIcon /></button>
              <button type="button" className="btn-primary" onClick={() => setAsking({ what: "new" })}><Plus size={14} />New docket</button>
            </div>
          )}
        </div>
        {list && !dockets.length && (
          <p className="empty">{q ? "No docket has that name." : "No dockets yet. Bookmarks don't need one: make one when you need them in an order."}</p>
        )}
        <ol className={layout === "grid" ? "bm-grid" : "bm-list"} aria-label="Dockets">
          {dockets.map((d) => (
            <DocketItem key={d.key} d={d} selecting={selecting} picked={picked.has(d.key)}
                        onPick={() => setPicked((p) => { const n = new Set(p); if (n.has(d.key)) n.delete(d.key); else n.add(d.key); return n; })}
                        onRename={() => setAsking({ what: "rename", d })} onDelete={() => setAsking({ what: "delete", ds: [d] })} />
          ))}
        </ol>
        {left > 0 && (
          <button type="button" className="add-more show-more" onClick={() => setLimit((n) => n + PAGE)}>
            Show {Math.min(PAGE, left)} more ({left} not shown)
          </button>
        )}
      </section>

      <Toast said={said} error={saveError} />
      {asking?.what === "new" && (
        <Prompt title="New docket" label="Name" confirm="Create" onCancel={cancel}
                onConfirm={(title) => {
                  const key = newKey("docket");
                  act({ op: "docket.create", key, title });
                  router.push(`/dockets/${encodeURIComponent(key)}`);
                }} />
      )}
      {asking?.what === "rename" && (
        <Prompt title="Rename docket" label="Name" initial={asking.d.title} confirm="Rename" onCancel={cancel}
                onConfirm={(title) => { act({ op: "docket.rename", key: asking.d.key, title }); setAsking(null); }} />
      )}
      {asking?.what === "delete" && (
        <Confirm title={asking.ds.length === 1 ? `Delete ${asking.ds[0].title || "this docket"}?` : `Delete ${asking.ds.length} dockets?`}
                 danger confirm={asking.ds.length === 1 ? "Delete docket" : "Delete dockets"} onCancel={cancel}
                 body="Only the dockets go. Every bookmark in them stays in Bookmarks."
                 onConfirm={() => drop(asking.ds)} />
      )}
    </main>
  );
}

function since(iso: string | undefined): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "changed just now";
  if (s < 3600) return `changed ${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `changed ${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `changed ${Math.floor(s / 86400)} d ago`;
  return `changed ${new Date(iso).toLocaleDateString()}`;
}

function DocketItem({ d, selecting, picked, onPick, onRename, onDelete }: {
  d: DocketSummary; selecting: boolean; picked: boolean; onPick: () => void; onRename: () => void; onDelete: () => void;
}) {
  const href = `/dockets/${encodeURIComponent(d.key)}`;
  const title = d.title || "Untitled docket";
  return (
    <li className={`bm-item-row${picked ? " picked" : ""}`}>
      {selecting && <input type="checkbox" className="pick" checked={picked} onChange={onPick} aria-label={`Select ${title}`} />}
      <Link href={href} className="bm-frame" aria-label={`Open ${title}`}>
        {d.first ? <Frame externalId={d.first.external_id} start={d.first.start} href={d.first.href}
                          page={d.first.kind === "finding" || d.first.kind === "passage" ? d.first.page ?? null : null} />
                 : <span className="bm-empty">Empty</span>}
      </Link>
      <div className="bm-body">
        <Link href={href} className="dk-title">{title}</Link>
        <div className="clip-meta">
          <span>{d.clips} {d.clips === 1 ? "clip" : "clips"}</span>
          <span className="mono">{clock(d.seconds)}</span>
          {!!d.media && <span>from {d.media} media</span>}
        </div>
        <span className="bm-note">{since(d.updated)}</span>
      </div>
      {!selecting && (
        <span className="bm-menu-at">
          <Menu label={`Actions for ${title}`} items={[
            { label: "Open", href },
            { label: "Rename", onSelect: onRename },
            { label: "Delete docket", danger: true, onSelect: onDelete },
          ]} />
        </span>
      )}
    </li>
  );
}
