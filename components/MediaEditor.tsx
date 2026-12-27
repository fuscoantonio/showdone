"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { closure, DEFAULT_CAPABILITIES, DOCUMENT_SUFFIXES, findsByTrait, IMAGE_SUFFIXES, LABELS, suffixOf, TRAIT_CAPABILITIES, UPLOAD_SUFFIXES, type Capability, type Refusal } from "@/lib/adding";
import { kindName, lengthLabel } from "@/lib/library";
import type { Trait } from "@/lib/traits";
import { Confirm } from "./Dialog";
import { Plus, Upload } from "./Icons";

type Entry = Capability & { applies_to: string[] };
type Item = {
  key: string;
  label: string;
  externalId?: string;
  sourceId?: number;
  id?: number | null;
  title?: string;
  duration?: number | null;
  phase: "sending" | "reading" | "ready" | "failed";
  sent?: number;
  error?: string;
};
type Estimate = { capabilities: { name: string; contents: number; paid: boolean; units?: number | null; unit?: string; usd?: number | null }[];
  usd: number; unpriced: string[]; unknown?: string[] };
export type Editing = { id: number; external_id: string; title: string; extent: number | null; kind: string;
  origin: string; collection_id: number | null; processing: Record<string, string> };
type Shelf = { id: number; title: string };
const NEW = "new";

const POLL_MS = 2000;
const PLURAL: Record<string, string> = { stretch: "stretches", hour: "hours" };
const RUN_STATE: Record<string, string> = { done: "Done", pending: "Waiting", failed: "Failed", never: "Not run" };

async function answer(res: Response): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, body: body && typeof body === "object" ? body : {} };
}

const said = (body: Record<string, unknown>, otherwise: string) => typeof body.detail === "string" ? body.detail : otherwise;
const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify(body) }).catch(() => null);

/* XHR, not fetch: only XHR reports how much of a large file has gone, and can be aborted. */
function send(file: File, progress: (part: number) => void, xhrs: Map<string, XMLHttpRequest>, key: string):
    Promise<{ ok: boolean; body: Record<string, unknown> }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhrs.set(key, xhr);
    const q = new URLSearchParams({ name: file.name });
    xhr.open("POST", `/api/add/upload?${q}`);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) progress(e.loaded / e.total); };
    const end = (r: { ok: boolean; body: Record<string, unknown> }) => { xhrs.delete(key); resolve(r); };
    xhr.onload = () => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not json */ }
      end({ ok: xhr.status >= 200 && xhr.status < 300, body });
    };
    xhr.onerror = () => end({ ok: false, body: { detail: "The app is not answering." } });
    xhr.onabort = () => end({ ok: false, body: { detail: "Removed." } });
    xhr.send(file);
  });
}

/* A name saved when the field is left, once the media exists on the service. */
function TitleField({ externalId, value, disabled, onSaved }: {
  externalId?: string; value: string; disabled?: boolean; onSaved: (title: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [note, setNote] = useState("");
  useEffect(() => setDraft(value), [value]);
  async function save() {
    const title = draft.trim();
    if (!externalId || !title || title === value) { setDraft(title || value); return; }
    const res = await fetch(`/api/media/${encodeURIComponent(externalId)}`, { method: "PATCH",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    if (res?.ok) { onSaved(title); setNote("Saved"); setTimeout(() => setNote(""), 1500); }
    else { setDraft(value); setNote("Not saved"); }
  }
  return (
    <span className="title-field">
      <input aria-label="Name" value={draft} disabled={disabled} maxLength={300}
        onChange={(e) => setDraft(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      <span className="field-note" role="status">{note}</span>
    </span>
  );
}

export function MediaEditor({ traits: declared, catalogue, editing, collections: shelves, collection: initial }: {
  traits: Trait[]; catalogue: Entry[]; editing?: Editing; collections: Shelf[]; collection?: number | null;
}) {
  const router = useRouter();
  const [collections, setCollections] = useState<Shelf[]>(shelves);
  const [collection, setCollection] = useState<number | null>(editing ? editing.collection_id : initial ?? null);
  const [naming, setNaming] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>(editing ? [{ key: `media:${editing.external_id}`, label: editing.title,
    externalId: editing.external_id, id: editing.id, title: editing.title, duration: editing.extent, phase: "ready" }] : []);
  const [refused, setRefused] = useState<Refusal[]>([]);
  const [links, setLinks] = useState("");
  const [traits, setTraits] = useState<Trait[]>(declared);
  const [looking, setLooking] = useState<string[]>(declared.map((t) => t.slug));
  const viable = catalogue.filter((c) => !editing || editing.processing[c.name] !== "not_viable");
  const [chosen, setChosen] = useState<string[]>(editing ? []
    : DEFAULT_CAPABILITIES.filter((c) => catalogue.some((e) => e.name === c)));
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [newTrait, setNewTrait] = useState<{ name: string; definition: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [asking, setAsking] = useState<"discard" | "delete" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const xhrs = useRef(new Map<string, XMLHttpRequest>());

  const patch = useCallback((key: string, change: Partial<Item>) =>
    setItems((list) => list.map((it) => it.key === key ? { ...it, ...change } : it)), []);

  /* polled until each is found: a poll that finds nothing changes nothing, so
     the loop reschedules itself rather than waiting on a change */
  const waiting = items.filter((it) => it.phase === "reading" && it.externalId).map((it) => it.externalId!);
  const waitingNow = useRef(waiting);
  waitingNow.current = waiting;
  const anyWaiting = waiting.length > 0;
  useEffect(() => {
    if (!anyWaiting) return;
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const ids = waitingNow.current;
      const res = ids.length ? await fetch(`/api/add/status?ids=${encodeURIComponent(ids.join(","))}`).catch(() => null) : null;
      if (stop) return;
      if (res?.ok) {
        const { body } = await answer(res);
        const found = (body.media as { externalId: string; id: number | null; title?: string; duration?: number | null }[]) ?? [];
        setItems((list) => list.map((it) => {
          const f = found.find((x) => x.externalId === it.externalId);
          return f && f.id ? { ...it, id: f.id, title: f.title, duration: f.duration, phase: "ready" } : it;
        }));
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => { stop = true; clearTimeout(timer); };
  }, [anyWaiting]);

  /* an upload in flight is lost if the page goes */
  const sending = items.some((it) => it.phase === "sending");
  useEffect(() => {
    if (!sending) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending]);

  async function addLinks() {
    setMessage("");
    setBusy(true);
    const res = await post("/api/add", { links });
    setBusy(false);
    if (!res) return setMessage("The app is not answering. Try again in a moment.");
    const { ok, body } = await answer(res);
    if (!ok) return setMessage(said(body, "The links were not added."));
    const added = (body.added as { externalId: string | null; uri: string; sourceId: number }[]) ?? [];
    setRefused((body.refused as Refusal[]) ?? []);
    setItems((list) => [...list, ...added.filter((v) => !list.some((it) => it.key === `link:${v.sourceId}`))
      .map((v): Item => ({ key: `link:${v.sourceId}`, label: v.uri, externalId: v.externalId ?? undefined, sourceId: v.sourceId, phase: "reading" }))]);
    setLinks("");
  }

  async function addFiles(files: FileList | File[]) {
    setMessage("");
    for (const file of Array.from(files)) {
      const key = `file:${file.name}:${file.size}:${file.lastModified}`;
      if (items.some((it) => it.key === key)) continue;
      setItems((list) => [...list, { key, label: file.name, phase: "sending", sent: 0 }]);
      const { ok, body } = await send(file, (part) => patch(key, { sent: part }), xhrs.current, key);
      if (ok && typeof body.externalId === "string") patch(key, { externalId: body.externalId, phase: "reading" });
      else if (body.detail !== "Removed.") patch(key, { phase: "failed", error: said(body, "Not uploaded.") });
    }
  }

  /* gone from the service too: an import is only what is still listed */
  async function remove(it: Item) {
    xhrs.current.get(it.key)?.abort();
    setItems((list) => list.filter((x) => x.key !== it.key));
    if (it.phase === "ready" && it.externalId) await fetch(`/api/media/${encodeURIComponent(it.externalId)}`, { method: "DELETE" }).catch(() => null);
    else if (it.sourceId) await fetch(`/api/links/${it.sourceId}`, { method: "DELETE" }).catch(() => null);
  }

  async function discard() {
    setBusy(true);
    await Promise.all(items.map(remove));
    router.push("/");
  }

  async function saveTrait() {
    if (!newTrait) return;
    setMessage("");
    const res = await post("/api/add/trait", newTrait);
    if (!res) return setMessage("The app is not answering. Try again in a moment.");
    const { ok, body } = await answer(res);
    if (!ok) return setMessage(said(body, "The trait was not added."));
    const t = body.trait as Trait;
    setTraits((list) => [...list, t]);
    setLooking((list) => [...list, t.slug]);
    setNewTrait(null);
  }

  /* filed as soon as each is a media, so leaving the page never leaves one unfiled */
  const filed = useRef(new Map<string, number | null>(editing ? [[editing.external_id, editing.collection_id]] : []));
  useEffect(() => {
    if (collection == null) return;
    for (const it of items) {
      const ext = it.externalId;
      if (it.phase !== "ready" || !ext || filed.current.get(ext) === collection) continue;
      filed.current.set(ext, collection);
      fetch(`/api/media/${encodeURIComponent(ext)}`, { method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ collection_id: collection }) }).then((res) => {
        if (!res.ok) throw new Error();
      }).catch(() => { filed.current.delete(ext); setMessage("A media could not be put in the collection. Try again in a moment."); });
    }
  }, [collection, items]);

  async function createCollection() {
    const title = (naming ?? "").trim();
    if (!title) return;
    setMessage("");
    const res = await post("/api/collections", { title });
    if (!res) return setMessage("The app is not answering. Try again in a moment.");
    const { ok, body } = await answer(res);
    if (!ok) return setMessage(said(body, "The collection was not created."));
    const made = { id: body.id as number, title: body.title as string };
    setCollections((list) => [...list, made]);
    setCollection(made.id);
    setNaming(null);
  }

  const needed = useMemo(() => closure(chosen, catalogue), [chosen, catalogue]);
  const ready = items.filter((it) => it.phase === "ready" && it.id).map((it) => it.id!);
  const finder = findsByTrait(chosen) || TRAIT_CAPABILITIES.some((c) => needed.has(c));
  const rerun = editing ? chosen.filter((c) => editing.processing[c] === "done") : [];

  useEffect(() => {
    if (!ready.length || !chosen.length) { setEstimate(null); return; }
    const timer = setTimeout(async () => {
      const res = await post("/api/add/estimate", { ids: ready, capabilities: chosen, traits: looking, rerun });
      if (!res) return;
      const { ok, body } = await answer(res);
      setEstimate(ok ? body as unknown as Estimate : null);
    }, 400);
    return () => clearTimeout(timer);
  }, [ready.join(","), chosen.join(","), looking.join(","), rerun.join(",")]);

  async function start() {
    setMessage("");
    setBusy(true);
    const res = await post("/api/add/request", { ids: ready, capabilities: chosen, traits: looking, rerun });
    if (!res) { setBusy(false); return setMessage("The app is not answering. Try again in a moment."); }
    const { ok, body } = await answer(res);
    if (!ok) { setBusy(false); return setMessage(said(body, "Nothing was started.")); }
    router.push(`/c/${collection ?? "all"}?state=processing`);
  }

  async function deleteIt() {
    if (!editing) return;
    setBusy(true);
    const res = await fetch(`/api/media/${encodeURIComponent(editing.external_id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) { setBusy(false); setAsking(null); return setMessage("It was not deleted. Try again in a moment."); }
    router.push("/");
  }

  const toggle = (list: string[], v: string) => list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const paid = estimate?.capabilities.filter((c) => c.paid && (c.units == null || c.units > 0)) ?? [];
  const unknown = (estimate?.unknown?.length ?? 0) > 0;
  const inFlight = items.some((it) => it.phase === "sending" || it.phase === "reading");
  const blocked = !ready.length || !chosen.length || (finder && !looking.length) || busy || inFlight || (!editing && collection == null);
  const cost = !editing && collection == null ? "Choose a collection first."
    : !ready.length ? (editing ? "" : "Add media to see what it costs.")
    : !chosen.length ? "Nothing chosen to run."
    : !estimate ? "Working out the cost…"
    : unknown ? "Not known yet: a length could not be read, so the cost cannot be worked out until it is transcribed."
    : !paid.length ? "Free: nothing chosen is paid, or it is already done."
    : estimate.unpriced.length ? "Part of this is not priced by this deployment."
    : `About $${estimate.usd.toFixed(2)}`;

  return (
    <div className="editor">
      <div className="editor-head">
        {editing
          ? <Link href="/" className="back">← Library</Link>
          : <button type="button" className="back" onClick={() => items.length ? setAsking("discard") : router.push("/")}>← Library</button>}
        <h1>{editing ? "Edit media" : "Add media"}</h1>
      </div>

      <section className="card" aria-labelledby="s-collection">
        <h2 id="s-collection">Collection</h2>
        {!editing && <p className="hint">Where this media goes in the library.</p>}
        <div className="row-actions">
          <label htmlFor="collection" className="sr">Collection</label>
          <select id="collection" className="field-select" value={naming !== null ? NEW : collection ?? ""}
            onChange={(e) => {
              if (e.target.value === NEW) return setNaming("");
              setNaming(null);
              if (e.target.value) setCollection(Number(e.target.value));
            }}>
            {collection == null && naming === null && <option value="">Choose a collection</option>}
            {collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            <option value={NEW}>New collection…</option>
          </select>
          {naming !== null && (
            <>
              <label htmlFor="collection-name" className="sr">New collection name</label>
              <input id="collection-name" className="field-text" value={naming} maxLength={300} placeholder="Name" autoFocus
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); createCollection(); } }} />
              <button type="button" className="btn-secondary" onClick={createCollection} disabled={!naming.trim()}>Create</button>
              <button type="button" className="btn-text" onClick={() => setNaming(null)}>Cancel</button>
            </>
          )}
        </div>
      </section>

      <section className="card" aria-labelledby="s-media">
        <h2 id="s-media">Media</h2>
        {!editing && (
          <>
            <p className="hint">Paste links, one per line, or drop video, audio, document (PDF, text, Markdown) or picture (JPEG, PNG, WebP) files. A link to many media, such as a channel or a list, is not taken: paste the media themselves.</p>
            <label htmlFor="links" className="sr">Video links</label>
            <textarea id="links" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="https://…" />
            <div className="row-actions">
              <button type="button" className="btn-secondary" onClick={addLinks} disabled={busy || !links.trim()}>Add links</button>
              <div className={`drop${dragging ? " on" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}>
                <button type="button" className="btn-secondary" onClick={() => fileInput.current?.click()}><Upload />Choose files</button>
                <span className="hint">or drop them here</span>
                <input ref={fileInput} type="file" multiple hidden accept={UPLOAD_SUFFIXES.map((s) => `.${s}`).join(",")}
                  onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
              </div>
            </div>
            {refused.length > 0 && (
              <ul className="refused" aria-label="Not added">
                {refused.map((r) => <li key={r.line}><span className="mono">{r.line}</span>: {r.reason}</li>)}
              </ul>
            )}
          </>
        )}
        {items.length > 0 && (
          <ul className="items" aria-label="Media in this import">
            {items.map((it) => (
              <li key={it.key} className={`item ${it.phase}`}>
                <TitleField externalId={it.phase === "ready" ? it.externalId : undefined} value={it.title || it.label}
                  disabled={it.phase !== "ready"} onSaved={(title) => patch(it.key, { title })} />
                <span className="item-state">
                  {it.phase === "sending" && `Uploading ${Math.round((it.sent ?? 0) * 100)}%`}
                  {it.phase === "reading" && "Reading…"}
                  {it.phase === "ready" && lengthLabel(editing?.kind
                    ?? (IMAGE_SUFFIXES.includes(suffixOf(it.label) ?? "") ? "image"
                      : DOCUMENT_SUFFIXES.includes(suffixOf(it.label) ?? "") ? "text" : "video"), it.duration) || "Added"}
                  {it.phase === "failed" && (it.error || "Not added")}
                </span>
                {!editing && <button type="button" className="btn-text" aria-label={`Remove ${it.title || it.label}`} onClick={() => remove(it)}>Remove</button>}
              </li>
            ))}
          </ul>
        )}
        {editing && <p className="hint">{kindName(editing.kind)} · {editing.origin === "upload" ? "uploaded" : "from a link"}</p>}
      </section>

      {finder && (
        <section className="card" aria-labelledby="s-traits">
          <h2 id="s-traits">What to look for</h2>
          <p className="hint">The moments worth stopping on, by trait.</p>
          <div className="chips-row" role="group" aria-labelledby="s-traits">
            {traits.map((t) => (
              <label key={t.slug} className="check" data-tip={t.definition}>
                <input type="checkbox" checked={looking.includes(t.slug)} style={{ accentColor: t.color }}
                  onChange={() => setLooking((l) => toggle(l, t.slug))} />
                {t.name}
              </label>
            ))}
            {!newTrait && (
              <button type="button" className="btn-small" onClick={() => setNewTrait({ name: "", definition: "" })}><Plus />New trait</button>
            )}
          </div>
          {newTrait && (
            <div className="new-trait">
              <label>Name
                <input value={newTrait.name} maxLength={60} placeholder="Product shown"
                  onChange={(e) => setNewTrait({ ...newTrait, name: e.target.value })} />
              </label>
              <label>Description
                <textarea rows={2} value={newTrait.definition} maxLength={600}
                  placeholder="A product or its logo is clearly shown or named. Not one passing in the background."
                  onChange={(e) => setNewTrait({ ...newTrait, definition: e.target.value })} />
              </label>
              <div className="row-actions">
                <button type="button" className="btn-primary" onClick={saveTrait}
                  disabled={!newTrait.name.trim() || !newTrait.definition.trim()}>Add trait</button>
                <button type="button" className="btn-text" onClick={() => setNewTrait(null)}>Cancel</button>
              </div>
            </div>
          )}
        </section>
      )}

      <details className="card fold" open={!!editing}>
        <summary><h2 id="s-run">{editing ? "Processing" : "Advanced: what runs"}</h2></summary>
        <p className="hint">{editing ? "What has run on this media. Tick what to run, or run again."
          : "The moment finder runs by default, with what it needs, and a document's text and pages are read. Add anything else this media should go through."}</p>
        <div className="caps">
          {viable.map((c) => {
            const by = needed.get(c.name);
            const state = editing?.processing[c.name];
            const locked = (!!by && !chosen.includes(c.name)) || state === "pending";
            return (
              <label key={c.name} className={`cap${chosen.includes(c.name) || by ? " on" : ""}`}>
                <input type="checkbox" checked={chosen.includes(c.name) || !!by} disabled={locked}
                  onChange={() => setChosen((l) => toggle(l, c.name))} />
                <span className="cap-name">{LABELS[c.name] ?? c.name}</span>
                {c.paid && <span className="paid">paid</span>}
                {state && <span className={`run-state ${state}`}>{state === "done" && chosen.includes(c.name) ? "Runs again" : RUN_STATE[state] ?? state}</span>}
                {by && !chosen.includes(c.name) && <span className="cap-note" data-tip={`Needed by ${LABELS[by] ?? by}`}>needed</span>}
              </label>
            );
          })}
        </div>
      </details>

      {paid.length > 0 && !unknown && (
        <section className="card" aria-labelledby="s-cost">
          <h2 id="s-cost">Cost</h2>
          {paid.map((c) => (
            <div key={c.name} className="cost-row">
              <span>{LABELS[c.name] ?? c.name}</span>
              <span className="mono">{c.units == null ? "unknown" : `${c.units} ${c.units === 1 ? c.unit : PLURAL[c.unit ?? ""] ?? `${c.unit}s`}`}</span>
              <span className="mono">{c.units == null ? "" : c.usd == null ? "not priced" : `$${c.usd.toFixed(2)}`}</span>
            </div>
          ))}
        </section>
      )}

      <div className="bottom-bar">
        {editing ? (
          <>
            <button type="button" className="btn-danger" onClick={() => setAsking("delete")} disabled={busy}>Delete</button>
            {(editing.processing.transcription === "done" || editing.processing.document_text === "done"
              || editing.processing.pages === "done") && (
              <Link href={`/v/${encodeURIComponent(editing.external_id)}`} className="btn-secondary">Review</Link>
            )}
          </>
        ) : (
          <button type="button" className="btn-secondary" onClick={() => items.length ? setAsking("discard") : router.push("/")} disabled={busy}>Back</button>
        )}
        <span className="spacer" />
        <span className="cost-total" role="status">{message || cost}</span>
        <button type="button" className="btn-primary" onClick={start} disabled={blocked}>
          {editing ? "Run" : `Start processing${ready.length > 1 ? ` ${ready.length} media` : ""}`}
        </button>
      </div>

      {asking === "discard" && (
        <Confirm title="Discard this import?" danger busy={busy} confirm="Discard" cancel="Keep editing"
          body={`The ${items.length === 1 ? "media" : `${items.length} media`} you added ${items.length === 1 ? "is" : "are"} deleted, and nothing runs.`}
          onCancel={() => setAsking(null)} onConfirm={discard} />
      )}
      {asking === "delete" && editing && (
        <Confirm title={`Delete ${editing.title}?`} danger busy={busy} confirm="Delete"
          body="Its file, transcript, moments and everything made from it are deleted. This cannot be undone."
          onCancel={() => setAsking(null)} onConfirm={deleteIt} />
      )}
    </div>
  );
}
