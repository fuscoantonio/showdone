import { cover, failure, safeId } from "@/lib/api";

/* A media's cover, from this app's own address: the browser never reaches the
   image's host, and the page's policy allows images from here only. */
export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  try {
    const c = await cover(externalId);
    if (!c) return Response.json({ detail: "No cover." }, { status: 404, headers: { "cache-control": "private, max-age=300" } });
    return new Response(c.body, { headers: { "content-type": c.type, "cache-control": "private, max-age=86400" } });
  } catch (err) {
    return failure(err);
  }
}
