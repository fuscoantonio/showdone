"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Confirm, Prompt } from "./Dialog";
import { Menu } from "./Menu";
import { Plus } from "./Icons";
import { kindName, SORTS, STATE_NAME, STATES } from "@/lib/library";

export function AutoRefresh({ every }: { every: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export function RemoveLink({ sourceId }: { sourceId: number }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="btn-small" onClick={() => setAsking(true)}>Remove</button>
      {asking && (
        <Confirm title="Remove this link?" body="Nothing was stored for it, so nothing else is lost." confirm="Remove" danger
          busy={busy} onCancel={() => setAsking(false)}
          onConfirm={async () => {
            setBusy(true);
            await fetch(`/api/links/${sourceId}`, { method: "DELETE" }).catch(() => null);
            setBusy(false);
            setAsking(false);
            router.refresh();
          }} />
      )}
    </>
  );
}

export function MediaMenu({ externalId, title, reviewable }: { externalId: string; title: string; reviewable: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = encodeURIComponent(externalId);
  const cancel = useCallback(() => { setAsking(false); setFailed(false); }, []);
  return (
    <>
      <Menu label={`Actions for ${title}`} items={[
        ...(reviewable ? [{ label: "Review", href: `/v/${id}` }] : []),
        { label: "Edit", href: `/media/${id}` },
        { label: "Delete", danger: true, onSelect: () => setAsking(true) },
      ]} />
      {asking && (
        <Confirm title={`Delete ${title}?`} danger busy={busy} confirm="Delete" onCancel={cancel}
          body={failed ? "It was not deleted. Try again in a moment."
            : "Its file, transcript, moments and everything made from it are deleted. This cannot be undone."}
          onConfirm={async () => {
            setBusy(true);
            const res = await fetch(`/api/media/${id}`, { method: "DELETE" }).catch(() => null);
            setBusy(false);
            if (!res?.ok) return setFailed(true);
            setAsking(false);
            router.refresh();
          }} />
      )}
    </>
  );
}

async function said(res: Response | null, otherwise: string): Promise<string> {
  const body = res ? await res.json().catch(() => null) : null;
  return typeof body?.detail === "string" ? body.detail : otherwise;
}

export function NewCollection() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = useCallback(() => { setOpen(false); setError(""); }, []);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}><Plus />New collection</button>
      {open && (
        <Prompt title="New collection" label="Name" confirm="Create" busy={busy} error={error} onCancel={cancel}
          onConfirm={async (title) => {
            setBusy(true);
            const res = await fetch("/api/collections", { method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ title }) }).catch(() => null);
            setBusy(false);
            if (!res?.ok) return setError(await said(res, "It was not created. Try again in a moment."));
            const made = await res.json();
            router.push(`/c/${made.id}`);
          }} />
      )}
    </>
  );
}

export function CollectionMenu({ id, title, count }: { id: number; title: string; count: number }) {
  const router = useRouter();
  const [asking, setAsking] = useState<"rename" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = useCallback(() => { setAsking(null); setError(""); }, []);
  return (
    <>
      <Menu label={`Actions for ${title}`} items={[
        { label: "Rename", onSelect: () => setAsking("rename") },
        { label: "Delete collection", danger: true, onSelect: () => setAsking("delete") },
      ]} />
      {asking === "rename" && (
        <Prompt title="Rename collection" label="Name" initial={title} confirm="Rename" busy={busy} error={error} onCancel={cancel}
          onConfirm={async (next) => {
            setBusy(true);
            const res = await fetch(`/api/collections/${id}`, { method: "PATCH", headers: { "content-type": "application/json" },
              body: JSON.stringify({ title: next }) }).catch(() => null);
            setBusy(false);
            if (!res?.ok) return setError(await said(res, "It was not renamed. Try again in a moment."));
            setAsking(null);
            router.refresh();
          }} />
      )}
      {asking === "delete" && (
        <Confirm title={`Delete ${title}?`} danger busy={busy} confirm="Delete collection" onCancel={cancel}
          body={error || (count
            ? `Only the collection goes. Its ${count === 1 ? "media stays" : `${count} media stay`} in the library, unfiled.`
            : "It is empty, so nothing else changes.")}
          onConfirm={async () => {
            setBusy(true);
            const res = await fetch(`/api/collections/${id}`, { method: "DELETE" }).catch(() => null);
            setBusy(false);
            if (!res?.ok) return setError("It was not deleted. Try again in a moment.");
            router.push("/");
          }} />
      )}
    </>
  );
}


/* Filters and sorting live in the address, so a view can be reloaded or shared. */
export function ListControls({ counts, total, kinds }: { counts: Record<string, number>; total: number; kinds: string[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const set = useCallback((key: string, value: string) => {
    const p = new URLSearchParams(sp.toString());
    if (value) p.set(key, value); else p.delete(key);
    router.replace(p.size ? `${path}?${p}` : path, { scroll: false });
  }, [router, path, sp]);
  useEffect(() => {
    if (q === (sp.get("q") ?? "")) return;
    const t = setTimeout(() => set("q", q.trim()), 300);
    return () => clearTimeout(t);
  }, [q, sp, set]);
  const state = sp.get("state") ?? "";
  return (
    <div className="toolbar">
      <div className="search-box" role="search">
        <label htmlFor="lib-q" className="sr">Find by name</label>
        <input id="lib-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name" />
      </div>
      <div className="filters" role="group" aria-label="State">
        <button type="button" aria-pressed={!state} onClick={() => set("state", "")}>All <span className="n">{total}</span></button>
        {STATES.map((s) => (
          <button key={s} type="button" aria-pressed={state === s} onClick={() => set("state", s)}>
            <span className={`dot ${s}`} aria-hidden="true" />{STATE_NAME[s]} <span className="n">{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
      <span className="spacer" />
      {kinds.length > 1 && (
        <select aria-label="Kind" value={sp.get("kind") ?? ""} onChange={(e) => set("kind", e.target.value)}>
          <option value="">Every kind</option>
          {kinds.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
        </select>
      )}
      <select aria-label="Sort" value={sp.get("sort") ?? "newest"} onChange={(e) => set("sort", e.target.value === "newest" ? "" : e.target.value)}>
        {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
  );
}
