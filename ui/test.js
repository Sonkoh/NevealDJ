const fs = require("fs");
const ffmpeg = require("fluent-ffmpeg");

/**
 * Extrae PCM float32 estéreo con fluent-ffmpeg y lo devuelve como Buffer.
 */
function decodeToPCMFloat32(inputPath, { sampleRate = 44100 } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let stderr = "";

    ffmpeg(inputPath)
      .noVideo()
      .audioChannels(2)
      .audioFrequency(sampleRate)
      .format("f32le") // raw float32 little-endian
      .on("start", () => {})
      .on("stderr", (line) => {
        // fluent-ffmpeg manda logs por acá
        stderr += line + "\n";
      })
      .on("error", (err) => {
        reject(new Error(`${err.message}\n${stderr}`));
      })
      .on("end", () => {
        resolve(Buffer.concat(chunks));
      })
      .pipe()
      .on("data", (c) => chunks.push(c))
      .on("error", (err) => reject(err));
  });
}

/**
 * Calcula peaks por columna (0..255) desde PCM float32 estéreo.
 */
function computePeaksStereoFloat32(pcmBuffer, width) {
  const f32 = new Float32Array(
    pcmBuffer.buffer,
    pcmBuffer.byteOffset,
    Math.floor(pcmBuffer.byteLength / 4)
  );

  const frames = Math.floor(f32.length / 2);
  const framesPerCol = Math.max(1, Math.floor(frames / width));

  const peaks = new Uint8Array(width);
  let frame = 0;

  for (let x = 0; x < width; x++) {
    let peak = 0;
    const end = Math.min(frames, frame + framesPerCol);

    for (; frame < end; frame++) {
      const L = f32[frame * 2];
      const R = f32[frame * 2 + 1];
      const a = Math.max(Math.abs(L), Math.abs(R));
      if (a > peak) peak = a;
    }

    peaks[x] = Math.max(0, Math.min(255, Math.round(peak * 255)));
  }

  return peaks;
}

/**
 * Convierte peaks (0..255) a SVG estilo “líneas densas”.
 * Usa currentColor para poder cambiar color por CSS.
 */
function peaksToSvg(peaks, { height = 140, barWidth = 1, gap = 0, strokeWidth = 1 } = {}) {
  const width = peaks.length * (barWidth + gap);
  const mid = height / 2;
  const pad = 2;
  const usable = mid - pad;

  let d = "";
  let xPos = 0;

  for (let i = 0; i < peaks.length; i++) {
    const amp = (peaks[i] / 255) * usable;
    const y1 = mid - amp;
    const y2 = mid + amp;
    const x = xPos + barWidth / 2;

    d += `M${x.toFixed(2)} ${y1.toFixed(2)} L${x.toFixed(2)} ${y2.toFixed(2)} `;
    xPos += barWidth + gap;
  }

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <path d="${d}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round"/>
</svg>`.trim();
}

async function main() {
  const input = process.argv[2];
  const out = process.argv[3] || "waveform.svg";
  const width = Number(process.argv[4] || 12000); // más = más detalle
  const height = Number(process.argv[5] || 160);

  if (!input) {
    console.error("Uso: node waveform-svg.js <audiofile> [out.svg] [width] [height]");
    process.exit(1);
  }

  const pcm = await decodeToPCMFloat32(input, { sampleRate: 44100 });
  const peaks = computePeaksStereoFloat32(pcm, width);
  const svg = peaksToSvg(peaks, { height, barWidth: 1, gap: 0, strokeWidth: 1 });

  fs.writeFileSync(out, svg, "utf8");
  console.log("OK ->", out);
}

main().catch((e) => {
  console.error(e?.stack || e);
  process.exit(1);
});
