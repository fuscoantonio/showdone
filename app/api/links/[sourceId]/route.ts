import { deleteLink, failure } from "@/lib/api";
import { notWritable, NO_STORE } from "@/lib/write";

export async function DELETE(_req: Request, { params }: { params: Promise<{ sourceId: string }> }) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const n = Number((await params).sourceId);
  if (!Number.isInteger(n) || n <= 0) return Response.json({ detail: "Not found" }, { status: 404, headers: NO_STORE });
  try {
    return Response.json(await deleteLink(n), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
