import type { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { failure, uploadRecording } from "@/lib/api";
import { suffixOf, titleOf, uploadId, UPLOAD_SUFFIXES } from "@/lib/adding";
import { sameSite } from "@/lib/origin";
import { COOKIE, NO_PASSWORD, password, valid } from "@/lib/session";
import { notWritable, NO_STORE } from "@/lib/write";

/* streamed through this server, so the browser never holds the write key */
export async function POST(req: NextRequest) {
  /* the middleware's check, here: the body must not pass through it (see middleware.ts) */
  if (!sameSite(req.method, req.headers, req.headers.get("host"))) {
    return Response.json({ detail: "Refused: not from the app's own pages." }, { status: 403, headers: NO_STORE });
  }
  const secret = password();
  if (!secret) return new Response(NO_PASSWORD, { status: 503, headers: NO_STORE });
  if (!(await valid(req.cookies.get(COOKIE)?.value, secret))) return Response.json({ detail: "Sign in first." }, { status: 401, headers: NO_STORE });
  const refuse = notWritable();
  if (refuse) return refuse;
  const name = (req.nextUrl.searchParams.get("name") ?? "").slice(0, 300);
  const suffix = suffixOf(name);
  if (!suffix) return Response.json({ detail: `Not a file this app takes (${UPLOAD_SUFFIXES.join(", ")}).` }, { status: 422, headers: NO_STORE });
  if (!req.body) return Response.json({ detail: "The file was empty." }, { status: 422, headers: NO_STORE });
  const externalId = uploadId(name, randomBytes(4).toString("hex"));
  try {
    /* its length is the service's to measure */
    await uploadRecording(req.body, { external_id: externalId, suffix, title: titleOf(name) });
  } catch (err) {
    return failure(err);
  }
  return Response.json({ externalId }, { headers: NO_STORE });
}
