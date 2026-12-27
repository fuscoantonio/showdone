import { failed, savedTraitOp } from "@/lib/db";
import { jsonBody, NO_STORE } from "@/lib/write";

/* a trait made while adding media: the app's own, like any other */
export async function POST(req: Request) {
  const body = await jsonBody(req);
  const name = typeof body?.name === "string" ? body.name : "";
  const definition = typeof body?.definition === "string" ? body.definition : "";
  try {
    const list = await savedTraitOp({ op: "add", name, definition });
    const added = list.find((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;
    return Response.json({ trait: added }, { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}
