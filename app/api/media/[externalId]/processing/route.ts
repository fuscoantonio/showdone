import { failure, mediaProcessing, safeId } from "@/lib/api";
import { notWritable, NO_STORE } from "@/lib/write";

export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string }> }) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404, headers: NO_STORE });
  try {
    return Response.json(await mediaProcessing(externalId), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
