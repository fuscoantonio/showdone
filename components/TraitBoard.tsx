"use client";

import { useCallback, useEffect, useState } from "react";
import { byName, judged, TRAIT_LIMIT, type Trait, type TraitOp } from "@/lib/traits";
import { PALETTE } from "@/lib/adding";
import { LayoutToggle, Toast, useLayout, useSaid } from "./Browse";
import { Confirm } from "./Dialog";
import { Menu } from "./Menu";
import { Plus, SelectIcon } from "./Icons";

const LAYOUT_KEY = "traits.view";

type Draft = { slug: string | null; name: string; short: string; color: string; definition: string };

/* The workspace's traits, written and changed here. Each change is sent
   alone and applied to the list as it is on the server, and the form says what
   it costs before it is saved: the analysis uses only the name and the
   description, so a change to either is a new version that a re-read buys. */
export function TraitBoard({ initial, writable }: { initial: Trait[] | null; writable: boolean }) {
  const [list, setList] = useState<Trait[]>(initial ?? []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Trait[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [said, setSaid] = useSaid();
  const cancelDelete = useCallback(() => setDeleting(null), []);
  const [layout, choose] = useLayout(LAYOUT_KEY);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };

  async function send(op: TraitOp, done: string): Promise<boolean> {
    setBusy(true);
    setError("");
    const res = await fetch("/api/traits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(op) }).catch(() => null);
    const body = res ? await res.json().catch(() => null) : null;
    setBusy(false);
    if (!res?.ok || !Array.isArray(body?.traits)) {
      setError(body?.detail ?? "Nothing was changed: it could not be saved. Try again in a moment.");
      return false;
    }
    setList(body.traits);
    if (done) setSaid(done);
    return true;
  }

  async function save() {
    if (!draft) return;
    const words = { name: draft.name, short: draft.short, color: draft.color, definition: draft.definition };
    const ok = draft.slug
      ? await send({ op: "edit", slug: draft.slug, ...words }, `Saved ${draft.name.trim()}.`)
      : await send({ op: "add", ...words }, `Added ${draft.name.trim()}.`);
    if (ok) setDraft(null);
  }

  /* one change at a time, each against the list as it is then: a teammate's meanwhile is kept */
  async function drop(ts: Trait[]) {
    for (const t of ts) if (!(await send({ op: "delete", slug: t.slug }, ""))) return;
    setSaid(ts.length === 1 ? `Deleted ${ts[0].name}.` : `Deleted ${ts.length} traits.`);
    setDeleting(null);
    stopSelecting();
  }

  const editing = !!draft;
  useEffect(() => {
    if (!editing) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setDraft(null); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [editing]);
  const before = draft?.slug ? list.find((t) => t.slug === draft.slug) : undefined;
  const ready = !!draft && !!draft.name.trim() && !!draft.definition.trim();
  const edit = (t: Trait) => setDraft({ slug: t.slug, name: t.name, short: t.short === t.name ? "" : t.short, color: t.color, definition: t.definition });

  return (
    <main className="bm-page">
      <aside className="bm-rail rail-text" aria-label="About traits">
        <p>A trait is a kind of moment, in your own words: what is said, how it feels, or what is on screen.</p>
        <p>Every media is analysed for each trait, and the timeline gives each its own lane: drag a lane there to put it where you like.</p>
        <p className="rail-head">What a change costs</p>
        <p>Media are analysed by each trait's name and description. Changing either is a new version: what was analysed keeps its moments, and analysing it again is paid, only when someone asks.</p>
        <p>The colour and the short label cost nothing.</p>
        <p>Deleting hides a trait's moments; adding the same trait back brings them back free.</p>
      </aside>

      <section className="bm-main" aria-label="Traits">
        <div className="bm-head">
          <div>
            <h1 className="title big">Traits</h1>
            <div className="meta"><span>{list.length} {list.length === 1 ? "trait" : "traits"}</span></div>
          </div>
          {writable && (selecting ? (
            <div className="actions" role="group" aria-label="Selected traits">
              <span className="pick-count">{picked.size} selected</span>
              <button type="button" className="btn-text" onClick={() => setPicked(new Set(list.map((t) => t.slug)))}>Select all {list.length}</button>
              <button type="button" className="btn-small edge danger" disabled={!picked.size}
                      onClick={() => setDeleting(list.filter((t) => picked.has(t.slug)))}>Delete</button>
              <button type="button" className="icon-btn edge" aria-pressed="true" aria-label="Done" data-tip="Done selecting" onClick={stopSelecting}><SelectIcon /></button>
            </div>
          ) : (
            <div className="actions">
              <LayoutToggle layout={layout} onChoose={choose} />
              <button type="button" className="icon-btn edge" disabled={!list.length} aria-label="Select" data-tip="Select several"
                      onClick={() => setSelecting(true)}><SelectIcon /></button>
              <button type="button" className="btn-primary" onClick={() => setDraft({ slug: null, name: "", short: "", color: "", definition: "" })}>
                <Plus size={14} />New trait
              </button>
            </div>
          ))}
          {!writable && <div className="actions"><LayoutToggle layout={layout} onChoose={choose} /></div>}
        </div>
        {initial === null && <p className="empty">Your traits could not be loaded. Reload to try again.</p>}
        {initial !== null && !list.length && <p className="empty">This workspace declares no traits yet, so nothing is read for moments.</p>}
        <ol className={layout === "grid" ? "bm-grid trait-grid" : "bm-list"} aria-label="Traits">
          {byName(list).map((t) => (
            <li key={t.slug} className={`bm-item-row trait-item${picked.has(t.slug) ? " picked" : ""}`} style={{ "--trait": t.color } as React.CSSProperties}>
              {selecting && (
                <input type="checkbox" className="pick" checked={picked.has(t.slug)} aria-label={`Select ${t.name}`}
                       onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(t.slug)) n.delete(t.slug); else n.add(t.slug); return n; })} />
              )}
              <div className="bm-body">
                <h2 className="trait-name"><span className="trait-dot" style={{ background: t.color }} />{t.name}</h2>
                <div className="clip-meta">
                  <span className="trait-short" data-tip="The short label, on the timeline and the moment cards">{t.short}</span>
                </div>
                <p className="trait-def" data-tip={t.definition.length > 160 ? t.definition : undefined}>{t.definition || "No description written yet."}</p>
              </div>
              {writable && !selecting && (
                <span className="bm-menu-at">
                  <Menu label={`Actions for ${t.name}`} items={[
                    { label: "Edit", onSelect: () => edit(t) },
                    { label: "Delete", danger: true, onSelect: () => setDeleting([t]) },
                  ]} />
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <Toast said={said} error={error} />
      {draft && (
        <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setDraft(null); }}>
          <div className="dialog wide" role="dialog" aria-modal="true" aria-label={before ? `Edit ${before.name}` : "New trait"}>
            <TraitForm draft={draft} onChange={setDraft} before={before} busy={busy} ready={ready} onSave={save} onCancel={() => setDraft(null)} />
          </div>
        </div>
      )}
      {deleting && (
        <Confirm title={deleting.length === 1 ? `Delete ${deleting[0].name}?` : `Delete ${deleting.length} traits?`} danger busy={busy}
                 confirm={deleting.length === 1 ? "Delete trait" : "Delete traits"} onCancel={cancelDelete}
                 body="Their lanes and moments leave every media. They are hidden, not erased: a trait added again with the same name and description brings them back without reading anything again."
                 onConfirm={() => void drop(deleting)} />
      )}
    </main>
  );
}

function TraitForm({ draft, onChange, before, busy, ready, onSave, onCancel }: {
  draft: Draft; onChange: (d: Draft) => void; before: Trait | undefined; busy: boolean; ready: boolean;
  onSave: () => void; onCancel: () => void;
}) {
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...draft, [k]: e.target.value });
  const rewords = before && judged(before, draft);
  const changed = before && (rewords || (draft.short || draft.name) !== before.short || draft.color.toUpperCase() !== before.color.toUpperCase());
  return (
    <form className="trait-form" aria-label={before ? `Edit ${before.name}` : "New trait"}
          onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onSave(); }}>
      <h2>{before ? `Edit ${before.name}` : "New trait"}</h2>
      <div className="trait-row">
        <label>Name
          <input className="field-text" value={draft.name} maxLength={TRAIT_LIMIT.name} placeholder="Product shown" autoFocus onChange={set("name")} />
        </label>
        <label>Short label
          <input className="field-text" value={draft.short} maxLength={TRAIT_LIMIT.short} placeholder={draft.name ? `${draft.name} (if left empty)` : "Product"}
                 data-tip="Shown on the timeline and the moment cards; the name when left empty" onChange={set("short")} />
        </label>
      </div>
      <fieldset className="swatches">
        <legend>Colour</legend>
        {PALETTE.map((c) => (
          <label key={c} className="swatch" style={{ background: c }} data-tip={c}>
            <input type="radio" name="colour" value={c} checked={draft.color.toUpperCase() === c.toUpperCase()}
                   onChange={() => onChange({ ...draft, color: c })} aria-label={`Colour ${c}`} />
          </label>
        ))}
        {/* any colour, beyond the ones offered */}
        <label className={`swatch custom${draft.color && !PALETTE.some((c) => c.toUpperCase() === draft.color.toUpperCase()) ? " chosen" : ""}`}
               data-tip="Any colour" style={draft.color && !PALETTE.some((c) => c.toUpperCase() === draft.color.toUpperCase()) ? { background: draft.color } : undefined}>
          <input type="color" value={draft.color || "#A9AEB6"} aria-label="Any colour"
                 onChange={(e) => onChange({ ...draft, color: e.target.value.toUpperCase() })} />
        </label>
        {!draft.color && !before && <span className="hint">One not in use is picked if you choose none.</span>}
      </fieldset>
      <label>Description
        <textarea rows={4} value={draft.definition} maxLength={TRAIT_LIMIT.definition} onChange={set("definition")}
                  placeholder="A product or its logo is clearly shown or named. Not one passing in the background." />
      </label>
      <p className={`cost${rewords ? " warn" : ""}`} role="status">
        {!before
          ? "Adding it analyses nothing now. Media added from here on are analysed for it; what is already there only when someone asks, which is paid."
          : rewords
            ? "A new name or description is a new version of the trait. What was already analysed keeps its moments; analysing it again under these words is paid, and happens only when someone asks for it."
            : changed ? "Only the colour or the short label changes: the analysis never uses them, so this costs nothing." : "Nothing changed yet."}
      </p>
      <div className="row-actions">
        <button type="submit" className="btn-primary" disabled={!ready || busy || (!!before && !changed)}>{before ? "Save" : "Add trait"}</button>
        <button type="button" className="btn-text" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
