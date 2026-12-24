/** Neveal Debug (development only): a copy of the music that the engine hears, on its way to the debug program. */
import type { AutoShow } from "../auto/auto.ts";

export const PCM_CHANNEL = "neveal-debug-pcm";
/** samples per second that are sent: enough up to 11 kHz */
export const PCM_RATE = 22050;

export function tapAudio(auto: AutoShow): void {
  const out = new BroadcastChannel(PCM_CHANNEL), feed = auto.feed.bind(auto), handle = auto.handle.bind(auto);
  let rate = 48000, pos = 0, sum = 0, n = 0, buf = new Int16Array(2205), fill = 0, wanted = false;
  out.onmessage = (e: MessageEvent<boolean>) => { if (typeof e.data === "boolean") wanted = e.data; };
  // whoever asked before this was ready asks again
  out.postMessage("ready");
  auto.handle = (m) => { if (m.t === "auto.audio") rate = m.rate; handle(m); };
  auto.feed = (pcm, now) => {
    if (wanted) for (let i = 0; i < pcm.length; i++) {
      // the mean of the samples that fall in each new one
      sum += pcm[i]; n++; pos += PCM_RATE;
      if (pos < rate) continue;
      pos -= rate;
      buf[fill++] = Math.max(-1, Math.min(1, sum / n)) * 32767;
      sum = n = 0;
      if (fill === buf.length) { out.postMessage(buf); buf = new Int16Array(2205); fill = 0; }
    }
    feed(pcm, now);
  };
}
