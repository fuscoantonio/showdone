import { createCollection, failure } from "@/lib/api";
import { jsonBody, notWritable, NO_STORE } from "@/lib/write";

export async function POST(req: Request) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const body = await jsonBody(req);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!title) return Response.json({ detail: "A collection needs a name." }, { status: 422, headers: NO_STORE });
  try {
    return Response.json(await createCollection(title.slice(0, 300)), { status: 201, headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
