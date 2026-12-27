/* A recording's sound, drawn: its loudness PER_S times a second, one byte
   each. Pure, so the tests drive it; making it from a file is `makepeaks`. */

/* Peaks a second: enough to see a pause, a laugh or a change of speaker. */
export const PER_S = 10;
/* decoded mono at this rate: plenty for loudness, and cheap to read */
export const RATE = 8000;

/* The loudest sample of every 1/PER_S s of mono 16-bit little-endian RATE Hz
   sound, scaled to 0..255; a last part-step counts as a step. */
export function loudness(pcm: Uint8Array): Uint8Array {
  const samples = Math.floor(pcm.length / 2);
  const step = RATE / PER_S;
  const n = Math.ceil(samples / step);
  const out = new Uint8Array(n);
  const view = new DataView(pcm.buffer, pcm.byteOffset, samples * 2);
  for (let i = 0; i < n; i++) {
    let loudest = 0;
    for (let j = i * step, end = Math.min(samples, j + step); j < end; j++) {
      const v = Math.abs(view.getInt16(j * 2, true));
      if (v > loudest) loudest = v;
    }
    out[i] = Math.min(255, Math.floor((loudest * 255) / 32767));
  }
  return out;
}
