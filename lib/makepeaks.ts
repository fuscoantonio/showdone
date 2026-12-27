/* Making a waveform from a recording's address: ffmpeg reads it as it
   comes and decodes the sound alone, so the file is never kept here. */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { loudness, RATE } from "./peaks.ts";

/* SHOWDONE_FFMPEG names one; else the one the app ships with */
export function ffmpegPath(): string {
  const named = (process.env.SHOWDONE_FFMPEG ?? "").trim();
  if (named) return named;
  const shipped = createRequire(import.meta.url)("ffmpeg-static") as string | null;
  if (!shipped) throw new Error("No ffmpeg for this platform: set SHOWDONE_FFMPEG to one");
  return shipped;
}

/* at most this long for one recording: an hour decodes in seconds */
const LIMIT_MS = 10 * 60 * 1000;

/* The shipped ffmpeg is a static build, which crashes looking up a host name
   on many Linux systems. So the recording is fetched here and handed to it on
   a loopback address, byte ranges passed through: a file with its index at the
   end needs them. */
async function relay(url: string, headers: Record<string, string>) {
  const path = `/${randomUUID()}`;
  const server = createServer(async (req, res) => {
    if (req.url !== path) { res.writeHead(404).end(); return; }
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    try {
      const r = await fetch(url, {
        headers: { ...headers, "accept-encoding": "identity", ...(req.headers.range ? { range: req.headers.range } : {}) },
        cache: "no-store", signal: gone.signal,
      });
      const pass = ["content-type", "content-length", "content-range", "accept-ranges"].flatMap((k) => {
        const v = r.headers.get(k);
        return v === null ? [] : [[k, v]];
      });
      res.writeHead(r.status, Object.fromEntries(pass));
      if (r.body) await pipeline(Readable.fromWeb(r.body as import("node:stream/web").ReadableStream), res);
      else res.end();
    } catch {
      /* ffmpeg moved to another place in the file, or the recording stopped answering */
      if (res.headersSent) res.destroy(); else res.writeHead(502).end();
    }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject).listen(0, "127.0.0.1", resolve); });
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`,
    close: () => { server.close(); server.closeAllConnections(); },
  };
}

export async function makePeaks(url: string, headers: Record<string, string> = {}, ffmpeg = ffmpegPath()): Promise<Uint8Array> {
  const from = await relay(url, headers);
  try {
    return await decode(from.address, ffmpeg);
  } finally {
    from.close();
  }
}

function decode(address: string, ffmpeg: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ["-v", "error", "-nostdin", "-i", address, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"],
                    { stdio: ["ignore", "pipe", "pipe"] });
    const parts: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), LIMIT_MS);
    p.stdout.on("data", (b: Buffer) => parts.push(b));
    p.stderr.on("data", (b: Buffer) => { if (err.length < 2000) err += b.toString(); });
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`ffmpeg could not read the recording (${code ?? signal}): ${err.trim().split("\n").at(-1) ?? ""}`));
      resolve(loudness(new Uint8Array(Buffer.concat(parts))));
    });
  });
}
