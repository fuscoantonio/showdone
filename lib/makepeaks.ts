/* Making a waveform from a recording's address: ffmpeg reads it as it
   comes and decodes the sound alone, so the file is never kept here. */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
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

export function makePeaks(url: string, headers: Record<string, string> = {}, ffmpeg = ffmpegPath()): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const sent = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("");
    const p = spawn(ffmpeg, ["-v", "error", "-nostdin", ...(sent ? ["-headers", sent] : []), "-i", url, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"],
                    { stdio: ["ignore", "pipe", "pipe"] });
    const parts: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), LIMIT_MS);
    p.stdout.on("data", (b: Buffer) => parts.push(b));
    p.stderr.on("data", (b: Buffer) => { if (err.length < 2000) err += b.toString(); });
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`ffmpeg could not read the recording (${code ?? "killed"}): ${err.trim().split("\n").at(-1) ?? ""}`));
      resolve(loudness(new Uint8Array(Buffer.concat(parts))));
    });
  });
}
