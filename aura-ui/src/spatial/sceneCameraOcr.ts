const MAX_SIDE = 960;
const MAX_PAYLOAD = 4 * 1024 * 1024;

export function allowSceneCameraOcr(
  location: Pick<Location, "protocol" | "hostname">,
  topLevel: boolean,
  secure: boolean,
): boolean {
  return topLevel && secure && location.protocol === "http:" && location.hostname === "127.0.0.1";
}

export function readSceneCameraFrame(
  video: HTMLVideoElement,
  createCanvas: () => HTMLCanvasElement = () => document.createElement("canvas"),
): string {
  const { videoWidth: width, videoHeight: height } = video;
  if (video.readyState < 2 || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
      || width < 1 || height < 1 || width > 8192 || height > 8192) {
    throw new Error("Kamera karesi henüz hazır değil.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = createCanvas();
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  try {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Kamera karesi okunamadı.");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    if (!png.startsWith(prefix) || png.length <= prefix.length || png.length > MAX_PAYLOAD + prefix.length) {
      throw new Error("Kamera karesi yerel PNG olarak hazırlanamadı.");
    }
    return png.slice(prefix.length);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
