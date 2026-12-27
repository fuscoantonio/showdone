import Link from "next/link";
import type { Metadata } from "next";
import { collectionList, contentList, mediaList, momentCounts, WRITABLE, type MomentCount, type CollectionRow, type LinkRow, type MediaRow } from "@/lib/api";
import { savedTraits } from "@/lib/db";
import type { Trait } from "@/lib/traits";
import { STATE_LABEL } from "@/lib/adding";
import { thumbOf } from "@/lib/library";
import { Header } from "@/components/Header";
import { MediaRows } from "@/components/MediaRows";
import { AutoRefresh, NewCollection, RemoveLink } from "@/components/LibraryActions";

export const metadata: Metadata = { title: "Library" };
export const dynamic = "force-dynamic";

const GROUPED = new Intl.NumberFormat("en-US");
const many = (n: number) => `${GROUPED.format(n)} media`;

export default async function Library() {
  return WRITABLE ? <Collections /> : <ReadOnly />;
}

async function Collections() {
  const [cols, all] = await Promise.all([collectionList(), mediaList(0, 500)]);
  const busy = all.links.length > 0 || all.media.some((m) => m.state === "processing");
  const newest = [...all.media].sort((a, b) => b.id - a.id).slice(0, 4);
  return (
    <>
      <Header active="library" />
      {busy && <AutoRefresh every={8000} />}
      <main className="wide">
        <div className="page-head">
          <h1>Library</h1>
          <div className="head-actions"><NewCollection /></div>
        </div>
        {all.links.length > 0 && <Links links={all.links} />}
        <ul className="cgrid" aria-label="Collections">
          <Card href="/c/all" title="All media" count={all.media.length} cover={newest} />
          {cols.collections.map((c) => <Card key={c.id} href={`/c/${c.id}`} title={c.title} count={c.count} cover={c.cover} />)}
          {cols.unfiled > 0 && <Card href="/c/unfiled" title="Unfiled" count={cols.unfiled} quiet
            cover={all.media.filter((m) => m.collection_id == null).sort((a, b) => b.id - a.id).slice(0, 4)} />}
        </ul>
        {!all.media.length && !cols.collections.length && (
          <p className="empty">Nothing here yet. Make a collection, then add media to it.</p>
        )}
      </main>
    </>
  );
}

function Card({ href, title, count, cover, quiet }: { href: string; title: string; count: number;
  cover: CollectionRow["cover"] | MediaRow[]; quiet?: boolean }) {
  const shown = cover.slice(0, 4);
  return (
    <li>
      <Link href={href} className={`ccard${quiet ? " quiet" : ""}`}>
        {shown.length
          ? <span className="cover" aria-hidden="true">{shown.map((m) => {
              const t = thumbOf(m);
              return <span key={m.external_id} style={t ? { backgroundImage: `url(${t})` } : undefined} />;
            })}</span>
          : <span className="cover empty-cover" aria-hidden="true">Empty</span>}
        <span className="ctitle">{title}</span>
        <span className="csub">{many(count)}</span>
      </Link>
    </li>
  );
}

function Links({ links }: { links: LinkRow[] }) {
  return (
    <ul className="media-list" aria-label="Links being read">
      {links.map((l) => (
        <li key={l.source_id} className="media-row">
          <span className="mthumb link" aria-hidden="true" />
          <span className="mtext">
            <span className="mtitle mono">{l.uri}</span>
            <span className="msub">{l.state === "failed" ? `Could not read this link: ${l.error ?? "no reason given"}` : "Reading the link…"}</span>
          </span>
          <span className={`chip-state ${l.state}`}>{STATE_LABEL[l.state]}</span>
          <span className="mactions"><RemoveLink sourceId={l.source_id} /></span>
        </li>
      ))}
    </ul>
  );
}

/* without the write key the app reads the public list, which has no states or collections */
async function ReadOnly() {
  const [traitList, got] = await Promise.all([savedTraits().catch(() => [] as Trait[]), contentList(0, 120)]);
  const media: MediaRow[] = got.content.map((r) => ({ id: r.id, external_id: r.external_id, title: r.title,
    extent: r.duration, kind: "video", origin: "link", uri: null, collection_id: null, failed: [], cover: null,
    state: r.segments > 0 ? "processed" : "unprocessed" }));
  const processed = media.filter((m) => m.state === "processed").map((m) => m.external_id);
  const counted: Record<string, MomentCount> = traitList.length && processed.length ? await momentCounts(processed).catch(() => ({})) : {};
  const known = new Set(traitList.map((t) => t.slug));
  /* moments of the team's traits, or null where the media was never analysed */
  const found = media.map((m) => {
    const got = counted[m.external_id];
    return got?.status === "ready" ? Object.entries(got.counts).reduce((n, [slug, k]) => n + (known.has(slug) ? k : 0), 0) : null;
  });
  return (
    <>
      <Header active="library" />
      <main className="wide">
        <div className="page-head"><h1>Library<span className="count">{many(media.length)}</span></h1></div>
        {media.length ? <MediaRows media={media} found={found} />
          : <p className="empty">Nothing here yet.</p>}
      </main>
    </>
  );
}
