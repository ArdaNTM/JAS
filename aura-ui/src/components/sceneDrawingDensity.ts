/** Limit only the renderer backing pixels, not viewport geometry, camera or export. */
export function sceneDrawingDensity(deviceRatio: number, economy: boolean, canvasFallback: boolean): number {
  const ratio = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  if (canvasFallback) return Math.min(economy ? 1 : 1.5, Math.max(1, ratio));
  return Math.min(economy ? 1 : 1.75, ratio);
}
