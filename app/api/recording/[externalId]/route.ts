import { failure, recording, safeId } from "@/lib/api";

/* a fresh signed link once the page's has expired; the token stays on the server */
export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  try {
    const r = await recording(externalId);
    if (!r) return Response.json({ detail: "This media has no stored file." }, { status: 404, headers: { "cache-control": "private, no-store" } });
    return Response.json(r, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    return failure(err);
  }
}
