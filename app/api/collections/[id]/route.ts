import { deleteCollection, failure, renameCollection } from "@/lib/api";
import { jsonBody, notWritable, NO_STORE } from "@/lib/write";

type Ctx = { params: Promise<{ id: string }> };

const idOf = async (params: Ctx["params"]) => {
  const { id } = await params;
  return /^\d{1,12}$/.test(id) ? Number(id) : null;
};

export async function PATCH(req: Request, { params }: Ctx) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const id = await idOf(params);
  if (!id) return Response.json({ detail: "Not found" }, { status: 404, headers: NO_STORE });
  const body = await jsonBody(req);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!title) return Response.json({ detail: "A collection needs a name." }, { status: 422, headers: NO_STORE });
  try {
    return Response.json(await renameCollection(id, title.slice(0, 300)), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const id = await idOf(params);
  if (!id) return Response.json({ detail: "Not found" }, { status: 404, headers: NO_STORE });
  try {
    return Response.json(await deleteCollection(id), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
