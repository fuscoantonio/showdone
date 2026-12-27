import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { capabilities, collectionList, mediaList, mediaProcessing, safeId, WRITABLE } from "@/lib/api";
import { savedTraits } from "@/lib/db";
import type { Trait } from "@/lib/traits";
import { Header } from "@/components/Header";
import { MediaEditor } from "@/components/MediaEditor";

export const metadata: Metadata = { title: "Edit media" };
export const dynamic = "force-dynamic";

export default async function Edit({ params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!WRITABLE) redirect("/add");
  if (!safeId(externalId)) notFound();
  const [declared, catalogue, all, cols] = await Promise.all([savedTraits().catch(() => [] as Trait[]), capabilities(), mediaList(0, 500), collectionList()]);
  const media = all.media.find((m) => m.external_id === externalId);
  if (!media) notFound();
  const { capabilities: processing } = await mediaProcessing(externalId);
  return (
    <>
      <Header active="library" />
      <main className="page">
        <MediaEditor traits={declared} catalogue={catalogue.capabilities}
          collections={cols.collections.map((c) => ({ id: c.id, title: c.title }))}
          editing={{ id: media.id, external_id: media.external_id, title: media.title, extent: media.extent,
                     kind: media.kind, origin: media.origin, collection_id: media.collection_id, processing }} />
      </main>
    </>
  );
}
