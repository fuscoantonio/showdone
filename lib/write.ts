import "server-only";
import { WRITABLE } from "./api";

export const NO_STORE = { "cache-control": "private, no-store" };

export function notWritable(what = "add media"): Response | null {
  return WRITABLE ? null : Response.json(
    { detail: `This app has no write key for its workspace (SHOWDONE_WRITE_KEY), so it cannot ${what}.` },
    { status: 503, headers: NO_STORE });
}

export async function jsonBody(req: Request): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
}

export const ids = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x > 0) : [];

export const names = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[a-z0-9_-]{1,64}$/.test(x)) : [];
