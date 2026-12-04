/** Encode only the already reviewed, bounded display canvas; never recapture. */
export function encodeWindowOcr(canvas: Pick<HTMLCanvasElement, "width" | "height" | "toDataURL">): string {
  const maxSide = 1280;
  if (!Number.isSafeInteger(canvas.width) || !Number.isSafeInteger(canvas.height)
      || canvas.width < 1 || canvas.height < 1 || canvas.width > maxSide || canvas.height > maxSide) {
    throw new Error("Pencere karesinin boyutu geçersiz.");
  }
  const prefix = "data:image/png;base64,";
  const png = canvas.toDataURL("image/png");
  const maxEncoded = Math.ceil(8 * 1024 * 1024 / 3) * 4;
  if (!png.startsWith(prefix) || png.length <= prefix.length || png.length > maxEncoded + prefix.length) {
    throw new Error("Pencere karesi desteklenen PNG biçiminde değil.");
  }
  return png.slice(prefix.length);
}
