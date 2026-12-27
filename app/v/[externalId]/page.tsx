import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { content, momentTraits, presence, recording, transcript } from "@/lib/api";
import { savedTraits } from "@/lib/db";
import type { Trait } from "@/lib/traits";
import { knownMoments, momentAt, sortMoments } from "@/lib/moments";
import { voices } from "@/lib/presence";
import { LEAD, WINDOW, youtubeId } from "@/lib/text";
import { day } from "@/lib/time";
import { Header } from "@/components/Header";
import { Review } from "@/components/video/Review";
import { DocumentReview } from "@/components/document/DocumentReview";
import { extentLabel } from "@/lib/document";
import { PER_S } from "@/lib/peaks";

type Props = {
  params: Promise<{ externalId: string }>;
  searchParams: Promise<{ t?: string; view?: string; p?: string; at?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { externalId } = await params;
  const c = await content(externalId).catch(() => null);
  return { title: c?.title ?? "Not in the library" };
}

/* The first transcript window is read here, so the page ARRIVES with words in it. */
/* what could not be loaded for the findings panel, as a person reads it: never what serves it */
function unread(saved: Trait[] | null, served: unknown): string | null {
  if (saved === null) return "Your traits could not be loaded, so no findings can be shown. Reload to try again.";
  if (served === undefined) return "The findings could not be loaded. Reload to try again.";
  return null;
}

export default async function ReviewPage({ params, searchParams }: Props) {
  const [{ externalId }, sp] = await Promise.all([params, searchParams]);
  const detail = await content(externalId);
  if (!detail) notFound();

  /* positions in characters, or pages or text to read: a document, reviewed as one */
  if (detail.locator_type === "char_offset" || detail.pages || detail.document) {
    const pages = detail.pages?.count ?? 0;
    const image = detail.content_type === "image";
    /* neither may take the page down; one that fails to load says so */
    const [served, saved] = await Promise.all([
      momentTraits(externalId).catch(() => undefined),
      savedTraits().catch(() => null),
    ]);
    const traitList = saved ?? [];
    return (
      <>
        <Header active="library" />
        <DocumentReview externalId={detail.external_id} title={detail.title} meta={[day(detail.published_at)].filter(Boolean)}
                        extent={image ? (detail.document?.length ? `${detail.document.length.toLocaleString("en-GB")} characters of text` : "")
                                : extentLabel(pages, detail.document?.length ?? null)} pages={pages} image={image}
                        sizes={detail.pages?.sizes ?? []} hasText={!!detail.document}
                        query={{ view: sp.view, p: sp.p, at: sp.at }}
                        answer={knownMoments(served ?? null, traitList)} traits={traitList} unread={unread(saved, served)} />
      </>
    );
  }

  /* none of these may take the page down: a part that fails shows nothing */
  const [heard, served, saved, stored] = await Promise.all([
    presence(externalId).then((r) => r.heard ?? []).catch(() => []),
    momentTraits(externalId).catch(() => undefined),
    savedTraits().catch(() => null),
    recording(externalId).catch(() => null),
  ]);
  const traitList = saved ?? [];
  const answer = knownMoments(served ?? null, traitList);
  const list = answer?.moments ?? [];
  const asked = sp.t !== undefined && sp.t !== "" ? Number(sp.t) : NaN;
  const fromUrl = Number.isFinite(asked) && asked >= 0 ? asked : null;
  const strongest = sortMoments(list, "heat")[0] ?? null;
  const t = fromUrl ?? strongest?.start ?? 0;
  const ref = fromUrl !== null ? momentAt(list, fromUrl)?.key ?? null : strongest?.key ?? null;
  const first = await transcript(externalId, Math.max(0, t - LEAD), WINDOW).catch(() => null);

  const total = detail.extent ?? 0;
  const names = voices(heard).slice(0, 3).map((v) => v.name);
  const provider = detail.action?.provider ?? null;
  const meta = [day(detail.published_at), provider ?? "", names.length ? `Heard: ${names.join(", ")}` : ""].filter(Boolean);

  return (
    <>
      <Header active="library" />
      <Review externalId={detail.external_id} title={detail.title} meta={meta} runtime={detail.extent_shown}
              total={total} href={detail.action?.href ?? ""} provider={provider}
              youtube={youtubeId(detail.action?.href)} cover={detail.cover ? `/api/cover/${encodeURIComponent(detail.external_id)}` : null}
              sound={detail.content_type === "audio" || stored?.content_type.startsWith("audio/") ? { perS: PER_S } : null} frameStep={detail.frame_interval_s || 1} linkAt={detail.link_at ?? null}
              answer={answer} traits={traitList} unread={unread(saved, served)}
              heard={heard} start={{ t, ref }} first={first} recording={stored?.url ?? null} />
    </>
  );
}
