import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { collectionList, mediaList, momentCounts, WRITABLE, type MomentCount } from "@/lib/api";
import { savedTraits } from "@/lib/db";
import { traitFor, type Trait } from "@/lib/traits";
import { narrowed, stateCounts, type View } from "@/lib/library";
import { Header } from "@/components/Header";
import { MediaBoard, type TraitTally } from "@/components/MediaBoard";
import { AutoRefresh } from "@/components/LibraryActions";

export const metadata: Metadata = { title: "Collection" };
export const dynamic = "force-dynamic";

/* drawn a page at a time; the moments of a page are counted in one call */
const PAGE = 60;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<View & { n?: string }> };

export default async function CollectionPage({ params, searchParams }: Props) {
  if (!WRITABLE) redirect("/");
  const { id } = await params;
  const view = await searchParams;
  const key = id === "all" ? undefined : id === "unfiled" ? "none" as const : /^\d{1,12}$/.test(id) ? Number(id) : null;
  if (key === null) notFound();
  const [cols, got, traitList] = await Promise.all([collectionList(), mediaList(0, 500, key), savedTraits().catch(() => [] as Trait[])]);
  const coll = typeof key === "number" ? cols.collections.find((c) => c.id === key) ?? null : null;
  if (typeof key === "number" && !coll) notFound();
  const title = coll?.title ?? (key === undefined ? "All media" : "Unfiled");
  const shown = traitList;
  const all = narrowed(got.media, view);
  const n = Math.min(500, Math.max(PAGE, Math.floor(Number(view.n)) || PAGE));
  const media = all.slice(0, n);
  /* how many moments of each trait a media has: what it is heavy in, at a glance */
  const processed = media.filter((m) => m.state === "processed").map((m) => m.external_id);
  const counted: Record<string, MomentCount> = shown.length && processed.length ? await momentCounts(processed).catch(() => ({})) : {};
  const known = new Set(shown.map((t) => t.slug));
  const tallies: Record<string, TraitTally | null> = {};
  for (const m of media) {
    const got = counted[m.external_id];
    tallies[m.external_id] = got?.status !== "ready" ? null : Object.entries(got.counts)
      .filter(([slug]) => known.has(slug))
      .map(([slug, n]) => { const t = traitFor(shown, slug); return { slug, short: t.short, name: t.name, color: t.color, n }; })
      .sort((a, b) => b.n - a.n || a.short.localeCompare(b.short));
  }
  return (
    <>
      <Header active="library" />
      {got.media.some((m) => m.state === "processing") && <AutoRefresh every={8000} />}
      <MediaBoard title={title} coll={coll} media={media} tallies={tallies}
                  total={narrowed(got.media, { ...view, state: undefined }).length} matched={all.length}
                  counts={stateCounts(got.media, view)} kinds={[...new Set(got.media.map((m) => m.kind))].sort()}
                  collections={cols.collections.map((c) => ({ id: c.id, title: c.title, count: c.count }))} writable={WRITABLE} />
    </>
  );
}
