/** A two-dimensional crop of an already checked image, not a camera or mesh. */
export const DETAIL_STOPS = [
  { id: "whole", label: "1× · tüm kare", n: 1, d: 1 },
  { id: "near", label: "1,5×", n: 3, d: 2 },
  { id: "detail", label: "2×", n: 2, d: 1 },
  { id: "close", label: "3×", n: 3, d: 1 },
] as const;
export type DetailStop = typeof DETAIL_STOPS[number]["id"];
export type PortraitDetail = Readonly<{ scale: DetailStop; x: number; y: number }>;

const SIZE = 10_000; // Normalized integer coordinate; origin is top-left of each stored PNG.
const MID = SIZE / 2;
const STEP = 500; // Five percentage points in the source, independent of viewport/dpi.
export const FULL_PORTRAIT_DETAIL: PortraitDetail = Object.freeze({ scale: "whole", x: MID, y: MID });

const steps = {
  left: [-STEP, 0],
  right: [STEP, 0],
  up: [0, -STEP],
  down: [0, STEP],
} as const;
export type DetailDirection = keyof typeof steps;

function multiplier(id: DetailStop) {
  return DETAIL_STOPS.find(stop => stop.id === id) ?? DETAIL_STOPS[0];
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function extent(scale: DetailStop) {
  const { n, d } = multiplier(scale);
  const half = MID * d / n;
  // Rounding inward prevents the CSS image exposing even a fractional outer gap.
  return { half, min: Math.ceil(half), max: Math.floor(SIZE - half), ratio: n / d };
}

function bounded(scale: DetailStop, x: number, y: number): PortraitDetail {
  const { min, max } = extent(scale);
  return {
    scale,
    x: clamp(Math.round(Number.isFinite(x) ? x : MID), min, max),
    y: clamp(Math.round(Number.isFinite(y) ? y : MID), min, max),
  };
}

export function zoomPortraitDetail(state: PortraitDetail, scale: string): PortraitDetail {
  const chosen = DETAIL_STOPS.find(stop => stop.id === scale);
  if (!chosen) return state;
  return bounded(chosen.id, state.x, state.y);
}

export function centerPortraitDetail(state: PortraitDetail): PortraitDetail {
  return bounded(state.scale, MID, MID);
}

export function stepPortraitDetail(state: PortraitDetail, direction: DetailDirection): PortraitDetail {
  const [dx, dy] = steps[direction];
  return bounded(state.scale, state.x + dx, state.y + dy);
}

/** Convert a selected point in the already cropped viewport back to source coordinates. */
export function pointPortraitDetail(state: PortraitDetail, x: number, y: number): PortraitDetail {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return state;
  const { ratio } = extent(state.scale);
  return bounded(state.scale, state.x + (x * SIZE - MID) / ratio, state.y + (y * SIZE - MID) / ratio);
}

export function projectPortraitDetail(state: PortraitDetail) {
  const safe = bounded(state.scale,state.x,state.y);
  const { half, ratio } = extent(safe.scale);
  const percentage = (value: number) => value / 100;
  const crop = {
    left: percentage(safe.x-half), top: percentage(safe.y-half),
    width: percentage(2*half), height: percentage(2*half),
  };
  // Pixel CSS geometry shared verbatim by both stored 320px images. Left/top
  // are not percentages of the enlarged image; they are viewport percentages.
  const layout = {
    width: `${ratio*100}%`,
    height: `${ratio*100}%`,
    left: `${percentage(MID-safe.x*ratio)}%`,
    top: `${percentage(MID-safe.y*ratio)}%`,
  };
  return {
    source: safe, crop, layout,
    xPercent: percentage(safe.x), yPercent: percentage(safe.y),
    viewPercent: Math.round(crop.width),
  };
}
