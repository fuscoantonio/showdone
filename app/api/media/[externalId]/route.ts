import { changeMedia, deleteMedia, failure, safeId, type MediaChange } from "@/lib/api";
import { jsonBody, notWritable, NO_STORE } from "@/lib/write";

type Ctx = { params: Promise<{ externalId: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404, headers: NO_STORE });
  const body = await jsonBody(req);
  const change: MediaChange = {};
  if (body && "title" in body) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return Response.json({ detail: "A name cannot be empty." }, { status: 422, headers: NO_STORE });
    change.title = title.slice(0, 300);
  }
  if (body && "collection_id" in body) {
    const c = body.collection_id;
    if (c !== null && !(Number.isInteger(c) && (c as number) > 0)) {
      return Response.json({ detail: "Not a collection." }, { status: 422, headers: NO_STORE });
    }
    change.collection_id = c as number | null;
  }
  if (!Object.keys(change).length) return Response.json({ detail: "Nothing to change." }, { status: 422, headers: NO_STORE });
  try {
    return Response.json(await changeMedia(externalId, change), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404, headers: NO_STORE });
  try {
    return Response.json(await deleteMedia(externalId), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
