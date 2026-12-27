import type { Metadata } from "next";
import { capabilities, collectionList, WRITABLE, WORKSPACE } from "@/lib/api";
import { savedTraits } from "@/lib/db";
import type { Trait } from "@/lib/traits";
import { Header } from "@/components/Header";
import { MediaEditor } from "@/components/MediaEditor";

export const metadata: Metadata = { title: "Add media" };
export const dynamic = "force-dynamic";

export default async function Add({ searchParams }: { searchParams: Promise<{ collection?: string }> }) {
  if (!WRITABLE) {
    return (
      <>
        <Header />
        <main className="page">
          <section className="card">
            <h2>Adding media is not set up</h2>
            <p className="hint">This app can read the {WORKSPACE} workspace but holds no key to add to it. The operator mints one
              (<span className="mono">POST /api/workspaces/{WORKSPACE}/write-key</span>) and sets it as
              <span className="mono"> SHOWDONE_WRITE_KEY</span> beside <span className="mono">SHOWDONE_TOKEN</span>.</p>
          </section>
        </main>
      </>
    );
  }
  const [declared, catalogue, cols, sp] = await Promise.all([savedTraits().catch(() => [] as Trait[]), capabilities(), collectionList(), searchParams]);
  const asked = Number(sp.collection);
  const collection = cols.collections.some((c) => c.id === asked) ? asked : null;
  return (
    <>
      <Header />
      <main className="page">
        <MediaEditor traits={declared} catalogue={catalogue.capabilities}
          collections={cols.collections.map((c) => ({ id: c.id, title: c.title }))} collection={collection} />
      </main>
    </>
  );
}
