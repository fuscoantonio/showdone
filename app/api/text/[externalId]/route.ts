import { documentText, failure, safeId } from "@/lib/api";

/* Read by the page once, after it arrives: a long document's passages would
   make the page itself slow to come. */
export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  try {
    const t = await documentText(externalId);
    if (!t) return Response.json({ detail: "The text has not been read yet." }, { status: 404, headers: { "cache-control": "private, no-store" } });
    return Response.json(t, { headers: { "cache-control": "private, max-age=60" } });
  } catch (err) {
    return failure(err);
  }
}
