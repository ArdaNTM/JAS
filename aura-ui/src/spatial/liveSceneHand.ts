import type { HandFrame, HandPreview } from "./sceneHandPreview";

export type SceneHandCursor = { x: number; y: number; grabbed: boolean };

export type LiveHandProgress = "searching" | "hand" | "holding" | "action";

export type LocalRgbFrame = { width: number; height: number; rgb: ArrayBuffer; close: () => void };
const EDGE = 384;
const GRAB_NOISE_RADIUS = .003;
const GRAB_ANCHOR_EPSILON = 1e-9;
// This is an observation bound, not a draw step. Slow camera samples
// legitimately span more travel than one draw; the scene queue draws it gradually.
const MAX_GRAB_OBSERVATION = .26;
const healthyHand = (hand: HandFrame): hand is NonNullable<HandFrame> => !!hand &&
  hand.confidence >= .8 && [hand.confidence, hand.thumb.x, hand.thumb.y, hand.index.x, hand.index.y]
    .every(n => Number.isFinite(n) && n >= 0 && n <= 1);
const centerOf = (hand: NonNullable<HandFrame>) => ({
  x: (hand.thumb.x + hand.index.x) / 2, y: (hand.thumb.y + hand.index.y) / 2,
});

type CaptureVideo = Pick<HTMLVideoElement, "videoWidth" | "videoHeight" | "readyState">;

/** Reuses one scratch surface for an explicitly active gesture session, never its pixels. */
export function createGestureFrameSampler(allocate = () => document.createElement("canvas")) {
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let ended = false;
  function close() {
    ended = true;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    canvas = null;
    ctx = null;
  }

  function sample(video: CaptureVideo): LocalRgbFrame | null {
    if (ended) return null;
    const { videoWidth: w, videoHeight: h } = video;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16 || video.readyState < 2) return null;
    const scale = Math.min(1, EDGE / Math.max(w, h));
    const width = Math.round(w * scale), height = Math.round(h * scale);
    if (width < 16 || height < 16) return null;
    canvas ??= allocate();
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx ??= canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    if (!ctx) return null;

    let rgba: Uint8ClampedArray | null = null;
    try {
      ctx.drawImage(video as HTMLVideoElement, 0, 0, width, height);
      rgba = ctx.getImageData(0, 0, width, height).data;
      if (rgba.length !== width * height * 4) return null;
      const rgb = new Uint8Array(width * height * 3);
      for (let inAt = 0, outAt = 0; inAt < rgba.length; inAt += 4) {
        rgb[outAt++] = rgba[inAt]; rgb[outAt++] = rgba[inAt + 1]; rgb[outAt++] = rgba[inAt + 2];
      }
      return { width, height, rgb: rgb.buffer,
        close: () => { if (rgb.buffer.byteLength > 0) rgb.fill(0); } };
    } finally {
      rgba?.fill(0);
      // The scratch surface outlives this call, so do not keep the captured frame on it.
      ctx.clearRect(0, 0, width, height);
    }
  }
  return { sample, close };
}

export const SCENE_GRAB_SENSITIVITIES = ["precise", "standard", "wide"] as const;
export type SceneGrabSensitivity = typeof SCENE_GRAB_SENSITIVITIES[number];

/** Produces only one-shot 3D deltas. A missing or ambiguous hand drops a grab. */
export function createLiveSceneGrab(
  publish: (change: HandPreview) => void,
  cursor: (position: SceneHandCursor | null) => void = () => {},
  mirrored = false,
  sensitivity: SceneGrabSensitivity = "standard",
) {
  const gain = sensitivity === "precise" ? 1.5 : sensitivity === "wide" ? 4.5 : 3;
  let previous: { x: number; y: number } | null = null;
  let closeCount = 0;
  function reset() { previous = null; closeCount = 0; cursor(null); }
  function consume(hands: readonly HandFrame[]): LiveHandProgress {
    const hand = hands.length === 1 ? hands[0] : null;
    if (!healthyHand(hand)) {
      reset();
      return "searching";
    }
    const distance = Math.hypot(hand.index.x - hand.thumb.x, hand.index.y - hand.thumb.y);
    // Reflect only the scene control coordinate, never the detector/OCR pixels.
    const rawCenter = centerOf(hand);
    const center = mirrored ? { x: 1 - rawCenter.x, y: rawCenter.y } : rawCenter;
    if (distance >= .085) { previous = null; closeCount = 0; cursor({ ...center, grabbed: false }); return "hand"; }
    if (previous) {
      cursor({ ...center, grabbed: true });
      const dx = center.x - previous.x, dy = center.y - previous.y;
      const travel = Math.hypot(dx, dy);
      // Ignore roundoff at the permitted edge so repeated identical samples stay idle.
      if (travel <= GRAB_NOISE_RADIUS + GRAB_ANCHOR_EPSILON) return "holding";
      // Move the anchor only by the distance beyond the noise radius. A near-boundary
      // sample no longer applies the entire dead zone as a step or snaps the anchor
      // across it. Sustained movement still accumulates, with no extra frame wait.
      const fraction = (travel - GRAB_NOISE_RADIUS) / travel;
      const moveX = dx * fraction, moveY = dy * fraction;
      previous = { x: previous.x + moveX, y: previous.y + moveY };
      const angle = (travel - GRAB_NOISE_RADIUS) * gain;
      const scale = angle > MAX_GRAB_OBSERVATION ? MAX_GRAB_OBSERVATION / angle : 1;
      publish({ selection: null, yaw: moveX * gain * scale, pitch: moveY * gain * scale, lost: false });
      return "action";
    } else {
      closeCount = distance <= .055 ? closeCount + 1 : 0;
      if (closeCount >= 3) {
        previous = center;
        cursor({ ...center, grabbed: true });
        publish({ selection: center, yaw: 0, pitch: 0, lost: false });
        return "holding";
      }
      cursor({ ...center, grabbed: false });
      return "hand";
    }
  }
  return { consume, reset };
}

/** One opted-in mode, calibrated against three stable two-hand observations. */
export function createLiveSceneZoom(publish: (cameraDelta: number) => void) {
  let neutral: number | null = null;
  let offset = 0;
  let stable: number[] = [];
  function reset() { neutral = null; offset = 0; stable = []; }

  function consume(hands: readonly HandFrame[]): LiveHandProgress {
    const [left, right] = hands;
    if (hands.length !== 2 || !healthyHand(left) || !healthyHand(right)) { reset(); return "searching"; }
    // Distance is symmetric: detector ordering or handedness never changes the sign.
    const a = centerOf(left), b = centerOf(right);
    const span = Math.hypot(a.x - b.x, a.y - b.y);
    if (span < .12 || span > .9) { reset(); return "searching"; }
    if (neutral === null) {
      if (stable.some(value => Math.abs(span - value) > .025)) stable = [];
      stable.push(span);
      if (stable.length === 3) {
        neutral = stable.reduce((sum, item) => sum + item, 0) / 3;
        stable = [];
      }
      return neutral === null ? "hand" : "holding";
    }
    const ratio = span / neutral - 1;
    const goal = Math.abs(ratio) < .045 ? 0 : Math.min(1.2, Math.max(-1.2, ratio * 3));
    const step = Math.min(.18, Math.max(-.18, goal - offset));
    if (Math.abs(step) < .012) return "holding";
    offset += step;
    publish(-step); // Camera distance decreases as the hands spread.
    return "action";
  }
  return { consume, reset };
}
