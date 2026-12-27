import type { NextRequest } from "next/server";
import { contentNow, failure, safeId } from "@/lib/api";
import { NO_STORE } from "@/lib/write";

export async function GET(req: NextRequest) {
  const wanted = (req.nextUrl.searchParams.get("ids") ?? "").split(",").filter((x) => x && safeId(x)).slice(0, 50);
  try {
    const found = await Promise.all(wanted.map(async (externalId) => {
      const c = await contentNow(externalId);
      return c ? { externalId, id: c.id, title: c.title, duration: c.extent } : { externalId, id: null };
    }));
    return Response.json({ media: found }, { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
