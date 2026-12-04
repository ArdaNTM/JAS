import type { HandFrame } from "./sceneHandPreview";

const landmarkCount = 21;
const maxFrameGapMs = 250;
const maxBatch = 24;
const finiteUnit = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

function asPoint(value: unknown): { x: number; y: number } | null {
  const entry = object(value);
  return entry && finiteUnit(entry.x) && finiteUnit(entry.y) ? { x: entry.x, y: entry.y } : null;
}

function readHands(value: unknown) {
  if (!Array.isArray(value) || value.length > 2) return [];
  const hands: Array<NonNullable<HandFrame>> = [];
  for (const candidate of value) {
    const hand = object(candidate);
    if (!hand || !finiteUnit(hand.confidence) || hand.confidence < 0.8
        || !Array.isArray(hand.points) || hand.points.length !== landmarkCount) return [];
    const thumb = asPoint(hand.points[4]), index = asPoint(hand.points[8]);
    if (!thumb || !index) return [];
    // The boundary retains only the two coordinates needed by 3D controls.
    hands.push({ confidence: hand.confidence, thumb, index });
  }
  return hands;
}

/** Converts a small batch of local detector messages to scene-only coordinates. */
export function adaptSceneDetectorFrames(batch: readonly unknown[], enabled: boolean) {
  const result: Array<readonly NonNullable<HandFrame>[]> = [];
  if (!enabled) return result;
  if (batch.length > maxBatch) throw new Error("Hareket verisi sınırı aşıldı.");
  let last: number | null = null;
  for (const raw of batch) {
    const frame = object(raw);
    const time = frame?.timeMs;
    if (typeof time !== "number" || !Number.isSafeInteger(time) || time < 0 || (last !== null && time <= last)) {
      result.push([]);
      continue;
    }
    if (last !== null && time - last > maxFrameGapMs) result.push([]);
    last = time;
    result.push(readHands(frame?.hands));
  }
  return result;
}
