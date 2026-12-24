/** Neveal Debug: turns a picture of the viewer into JPEG away from the thread that draws the show */
let canvas: OffscreenCanvas | null = null;
self.onmessage = (e: MessageEvent<ImageBitmap>) => {
  const b = e.data;
  if (!canvas || canvas.width !== b.width || canvas.height !== b.height) canvas = new OffscreenCanvas(b.width, b.height);
  canvas.getContext("2d")!.drawImage(b, 0, 0);
  b.close();
  void canvas.convertToBlob({ type: "image/jpeg", quality: 0.72 }).then((j) => j.arrayBuffer()).then((j) => (self as unknown as Worker).postMessage(j, [j]), () => {});
};
