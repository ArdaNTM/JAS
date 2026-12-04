type Point = { x: number; y: number };
export type HandFrame = { confidence: number; thumb: Point; index: Point } | null;
export type HandPreview = { selection: Point | null; yaw: number; pitch: number; lost: boolean };
const within = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

export function reviewHandFrames(frames: readonly HandFrame[], enabled: boolean): HandPreview {
  const result: HandPreview = { selection: null, yaw: 0, pitch: 0, lost: false };
  if (!enabled) return result;
  if (frames.length > 48) throw new Error("Hareket örneği çok uzun.");
  let previous: Point | null = null, closeCount = 0, grabbed = false;
  for (const frame of frames) {
    if (!frame || frame.confidence < 0.8 || !within(frame.confidence)
        || ![frame.thumb.x, frame.thumb.y, frame.index.x, frame.index.y].every(within)) {
      previous = null;
      closeCount = 0;
      grabbed = false;
      result.lost = true;
      continue;
    }
    const distance = Math.hypot(frame.index.x - frame.thumb.x, frame.index.y - frame.thumb.y);
    const center = { x: (frame.thumb.x + frame.index.x) / 2, y: (frame.thumb.y + frame.index.y) / 2 };
    if (!grabbed) {
      closeCount = distance <= 0.055 ? closeCount + 1 : 0;
      if (closeCount >= 3) {
        grabbed = true;
        previous = center;
        result.selection = center;
      }
    } else if (distance >= 0.085) {
      grabbed = false;
      previous = null;
      closeCount = 0;
    } else if (previous) {
      result.yaw = clamp(result.yaw + clamp((center.x - previous.x) * 3, 0.18), 0.9);
      result.pitch = clamp(result.pitch + clamp((center.y - previous.y) * 3, 0.18), 0.7);
      previous = center;
    }
  }
  return result;
}

const hand = (x: number, y: number, distance = 0.03): HandFrame =>
  ({ confidence: 0.96, thumb: { x: x - distance / 2, y }, index: { x: x + distance / 2, y } });

export function sceneHandExample(lost: boolean): HandFrame[] {
  return [hand(0.5, 0.5, 0.12), hand(0.5, 0.5), hand(0.5, 0.5), hand(0.5, 0.5),
    hand(0.55, 0.53), ...(lost ? [null, hand(0.85, 0.8)] : [hand(0.61, 0.57)]),
    hand(0.61, 0.57, 0.12)];
}
