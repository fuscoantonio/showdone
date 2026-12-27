import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { levels, speakerAt, windowBars, windowOf, WINDOW_S, zoomed } from "../lib/waveform.ts";
import { loudness } from "../lib/peaks.ts";
import { ffmpegPath, makePeaks } from "../lib/makepeaks.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

check("the strip shows two minutes around the playhead, held inside the media",
  [windowOf(1800, 4353), windowOf(10, 4353), windowOf(4350, 4353), windowOf(30, 90)],
  [{ from: 1800 - WINDOW_S / 2, to: 1800 + WINDOW_S / 2 }, { from: 0, to: WINDOW_S }, { from: 4353 - WINDOW_S, to: 4353 }, { from: 0, to: 90 }]);
/* a steady recording: most peaks between 100 and 140, a few silent */
const steady = Uint8Array.from({ length: 1000 }, (_, i) => (i % 50 === 0 ? 0 : 100 + (i % 41)));
check("a media's own quiet and loud are its 10th and 98th percentile, not 0 and 255", levels(steady), { low: 103, high: 140 });
/* ten peaks a second: one loud second, one silent, one in between */
const p = Uint8Array.from([...Array(10).fill(200), ...Array(10).fill(0), ...Array(10).fill(100)]);
check("each bar is the typical loudness of its share of the window, scaled between quiet and loud",
  windowBars(p, 10, 0, 3, 3, { low: 0, high: 200 }), [1, 0, 0.5]);
check("a window over part of the media reads only that part",
  windowBars(p, 10, 1, 3, 2, { low: 0, high: 200 }), [0, 0.5]);
check("past the end is silence, not an error", windowBars(p, 10, 2, 4, 2, { low: 0, high: 200 }), [0.5, 0]);
check("zooming steps through the spans and stops at either end; the widest is the whole media",
  [zoomed(WINDOW_S, "in"), zoomed(WINDOW_S, "out"), zoomed(30, "in"), zoomed(Infinity, "out"), windowOf(500, 4353, Infinity)],
  [60, 300, 30, Infinity, { from: 0, to: 4353 }]);
const talk = [{ start: 0, end: 10, color: "a" }, { start: 10, end: 20, color: "b" }];
check("a bar takes the colour of whoever talks at its time, from start up to end",
  [speakerAt(talk, 0, "-"), speakerAt(talk, 9.9, "-"), speakerAt(talk, 10, "-"), speakerAt(talk, 25, "-")], ["a", "a", "b", "-"]);

/* Making it here: the core's own `loudness`, ported, so a waveform made
   by the app reads as one the service made. Expected values are what the
   core's function returned on the same input. */
const pcm = (vals) => { const b = new Uint8Array(vals.length * 2); const v = new DataView(b.buffer); vals.forEach((x, i) => v.setInt16(i * 2, x, true)); return b; };
check("loudness: the loudest of each tenth of a second, either sign, scaled to a byte; a last part counts",
  [...loudness(pcm([0, 32767, ...Array(798).fill(100), -32768, ...Array(799).fill(16384), 100]))], [255, 255, 0]);
check("loudness: half the loudest reads as half", [...loudness(pcm(Array(800).fill(16384)))], [127]);
check("loudness: nothing is nothing", loudness(new Uint8Array(0)).length, 0);

const dir = mkdtempSync(join(tmpdir(), "peaks-"));
const wav = join(dir, "tone.wav");
execFileSync(ffmpegPath(), ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-f", "lavfi", "-i",
  "anullsrc=r=44100:cl=mono:d=1", "-filter_complex", "[0:a]volume=0.5,aresample=44100[a];[a][1:a]concat=n=2:v=0:a=1", wav]);
const body = readFileSync(wav);
/* an m4a keeps its index at the end unless told otherwise: read only by asking for ranges */
const m4a = join(dir, "tone.m4a");
execFileSync(ffmpegPath(), ["-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=d=60:a=0.5", "-c:a", "aac", "-b:a", "192k", m4a]);
const late = readFileSync(m4a);
let ranges = 0;
const srv = createServer((req, res) => {
  if (req.url === "/late.m4a") {
    const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
    if (from) ranges += 1;
    res.writeHead(206, { "content-type": "audio/mp4", "accept-ranges": "bytes", "content-length": late.length - from,
                         "content-range": `bytes ${from}-${late.length - 1}/${late.length}` });
    res.end(late.subarray(from)); return;
  }
  if (req.url === "/kept.wav" ? req.headers["x-key"] !== "k" : req.url !== "/tone.wav") { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "audio/wav" }); res.end(body);
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const at = `http://127.0.0.1:${srv.address().port}`;
check("made from a recording's address as it streams: two seconds of tone, then a second of quiet, as the core made them",
  [...await makePeaks(`${at}/tone.wav`)], [...Array(20).fill(16), ...Array(10).fill(0)]);
check("an address with a host name is read as one with a number",
  await makePeaks(`${at.replace("127.0.0.1", "localhost")}/tone.wav`).then((w) => w.length, (e) => e.message), 30);
check("a file with its index at the end is read whole, from the place it asks for",
  [Math.round((await makePeaks(`${at}/late.m4a`)).length / 10), ranges > 0], [60, true]);
check("a recording behind a key is read with it, and not without",
  [(await makePeaks(`${at}/kept.wav`, { "x-key": "k" })).length, await makePeaks(`${at}/kept.wav`).then(() => "made", () => "refused")], [30, "refused"]);
check("an address that does not answer with sound is an error, not an empty waveform",
  await makePeaks(`${at}/gone.wav`).then(() => "made", (e) => /could not read/.test(e.message)), true);
srv.close();

console.log(FAILED.join("\n"));
console.log(`waveform: ${PASS} passed, ${FAILED.length} failed`);
process.exit(FAILED.length ? 1 : 0);
