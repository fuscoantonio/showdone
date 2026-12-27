/* Makes test/fixtures/clip.webm: each frame shows its own time, so a
   screenshot says where the video is. VP8 in WebM because playwright's
   Chromium has no H.264. A keyframe every second keeps a seek exact. */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "fixtures", "clip.webm");
const SECONDS = 120, FPS = 4, W = 320, H = 180;
const CACHE = `${process.env.HOME}/.cache/ms-playwright`;
const FFMPEG = process.env.PLAYWRIGHT_FFMPEG
  ?? join(CACHE, readdirSync(CACHE).find((d) => d.startsWith("ffmpeg-")) ?? "ffmpeg", "ffmpeg-linux");

/* this workstation has no system NSS or ALSA; the libraries Chromium needs
   were unpacked under ~/.cache/pwlibs, and are used when they are there */
const LIBS = `${process.env.HOME}/.cache/pwlibs/root/usr/lib/x86_64-linux-gnu`;
const b = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
  env: existsSync(LIBS) ? { ...process.env, LD_LIBRARY_PATH: [LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") } : process.env,
});
const p = await b.newPage();
await p.setContent(`<canvas id="c" width="${W}" height="${H}"></canvas>`);
const ff = spawn(FFMPEG, ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "pipe:0",
  "-c:v", "libvpx", "-b:v", "20k", "-g", String(FPS), "-pix_fmt", "yuv420p", OUT], { stdio: ["pipe", "inherit", "inherit"] });
for (let i = 0; i < SECONDS * FPS; i += 1) {
  const url = await p.evaluate(([t, w, h, total]) => {
    const c = document.getElementById("c"), g = c.getContext("2d");
    g.fillStyle = "#14161a"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#3d7eff"; g.fillRect(0, h - 12, (w * t) / total, 12);
    g.fillStyle = "#edeef0"; g.font = "bold 56px monospace"; g.textAlign = "center"; g.textBaseline = "middle";
    const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.round((t % 1) * 10);
    g.fillText(`${m}:${String(s).padStart(2, "0")}.${d}`, w / 2, h / 2 - 6);
    return c.toDataURL("image/jpeg", 0.85);
  }, [i / FPS, W, H, SECONDS]);
  if (!ff.stdin.write(Buffer.from(url.split(",")[1], "base64"))) await new Promise((r) => ff.stdin.once("drain", r));
}
ff.stdin.end();
const code = await new Promise((r) => ff.on("close", r));
await b.close();
console.log(code === 0 ? `wrote ${OUT}` : `ffmpeg exited ${code}`);
process.exit(code ?? 1);
