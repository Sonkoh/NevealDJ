/** Worker: renders one synthetic dance track and answers with a WAV file (16 bit mono). */
import { makeTrack } from "./synth.ts";

const scope = self as unknown as { onmessage: ((e: MessageEvent<number>) => void) | null; postMessage(m: ArrayBuffer, t: Transferable[]): void };

scope.onmessage = (e) => {
  const tr = makeTrack(e.data, { genre: "festival" });
  const n = tr.pcm.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const s = (o: number, x: string) => { for (let i = 0; i < x.length; i++) v.setUint8(o + i, x.charCodeAt(i)); };
  s(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, tr.rate, true); v.setUint32(28, tr.rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n * 2, true);
  let pk = 0.01;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(tr.pcm[i]));
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, (tr.pcm[i] / pk) * 19000, true);
  scope.postMessage(buf, [buf]);
};
