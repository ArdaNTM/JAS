export type OrthographicViewId = "front" | "side" | "top";
export type EnvelopeAxis = "width" | "height" | "depth";
export type ViewMeasurement = Readonly<{ scalePx: number; horizontalPx: number; verticalPx: number }>;
export type ReferenceCheck = Readonly<{ lengthMm: number; spanPx: number }>;
export type ReferenceChecks = Partial<Record<OrthographicViewId, ReferenceCheck>>;
export type ViewMeasurements = Readonly<Record<OrthographicViewId, ViewMeasurement>>;
export type Envelope = Readonly<Record<EnvelopeAxis, number>>;
export const ORTHOGRAPHIC_VIEWS = [
  { id: "front", axes: ["width", "height"] },
  { id: "side", axes: ["depth", "height"] },
  { id: "top", axes: ["width", "depth"] },
] as const;
export const ENVELOPE_AXES = ["width", "height", "depth"] as const;

export const DEMO_REFERENCE_MM = 20;
export const DEMO_VIEWS: ViewMeasurements = Object.freeze({
  front: Object.freeze({ scalePx: 40, horizontalPx: 160, verticalPx: 100 }),
  side: Object.freeze({ scalePx: 60, horizontalPx: 90, verticalPx: 150 }),
  top: Object.freeze({ scalePx: 80, horizontalPx: 320, verticalPx: 120 }),
});

const bounded = (value: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

export function parseMeasurement(value: string) {
  const clean = value.trim();
  return /^\d{1,5}(?:[.,]\d{1,3})?$/.test(clean) ? Number(clean.replace(",", ".")) : NaN;
}

type AxisEstimate = Readonly<{ first: number; second: number; delta: number; tolerance: number }>;
export type EnvelopeOutcome =
  | { kind: "reference"; }
  | { kind: "view"; view: OrthographicViewId }
  | { kind: "range"; axis: EnvelopeAxis }
  | { kind: "check-input"; view: OrthographicViewId }
  | { kind: "check-disagreement"; view: OrthographicViewId; primaryScale: number; checkScale: number; differencePercent: number }
  | { kind: "disagreement"; axis: EnvelopeAxis; estimate: AxisEstimate }
  | { kind: "envelope"; dimensions: Envelope; estimates: Readonly<Record<EnvelopeAxis, AxisEstimate>>;
      mmPerPixel: Readonly<Record<OrthographicViewId, number>>; checkedViews?: readonly OrthographicViewId[] };

/** Accepts manually measured spans and a known in-plane scale. Does not read images,
    infer shapes, rectify perspective, or certify accuracy. */
export function estimateOrthographicEnvelope(referenceMm: number, views: ViewMeasurements,
  referenceChecks: ReferenceChecks = {}): EnvelopeOutcome {
  if (!bounded(referenceMm, 1, 1000)) return { kind: "reference" };
  const observations: Record<EnvelopeAxis, number[]> = { width: [], height: [], depth: [] };
  const mmPerPixel = { front: 0, side: 0, top: 0 };
  const checkedViews: OrthographicViewId[] = [];
  for (const { id, axes } of ORTHOGRAPHIC_VIEWS) {
    const view = views[id];
    if (!view || !bounded(view.scalePx, 10, 20000) || !bounded(view.horizontalPx, 1, 20000)
        || !bounded(view.verticalPx, 1, 20000)) return { kind: "view", view: id };
    const scale = referenceMm / view.scalePx;
    const check = referenceChecks[id];
    if (check !== undefined) {
      if (!bounded(check.lengthMm, 1, 1000) || !bounded(check.spanPx, 10, 20000)) return { kind: "check-input", view: id };
      const checkScale = check.lengthMm / check.spanPx;
      // Both references are on this view. Different views may have different scales.
      const differencePercent = 100 * Math.abs(scale - checkScale) / ((scale + checkScale) / 2);
      if (differencePercent > 2 + 1e-10) return { kind: "check-disagreement", view: id,
        primaryScale: scale, checkScale, differencePercent };
      checkedViews.push(id);
    }
    mmPerPixel[id] = scale;
    const values = [view.horizontalPx * scale, view.verticalPx * scale];
    for (const [index, axis] of axes.entries()) {
      if (!bounded(values[index], 1, 10000)) return { kind: "range", axis };
      observations[axis].push(values[index]);
    }
  }

  const dimensions = { width: 0, height: 0, depth: 0 };
  const estimates = {} as Record<EnvelopeAxis, AxisEstimate>;
  for (const axis of ENVELOPE_AXES) {
    const [first, second] = observations[axis];
    const mean = (first + second) / 2;
    const delta = Math.abs(first - second);
    // Compare repeated measurements after unit conversion, never raw pixel size.
    const tolerance = Math.max(1, mean * 0.02);
    const estimate = { first, second, delta, tolerance };
    if (delta > tolerance) return { kind: "disagreement", axis, estimate };
    estimates[axis] = estimate;
    // Keep an enclosing extent for the supplied numbers rather than shrinking to their mean.
    dimensions[axis] = Math.max(first, second);
  }
  return { kind: "envelope", dimensions, estimates, mmPerPixel, ...(checkedViews.length ? { checkedViews } : {}) };
}

export function projectEnvelope(dimensions: Envelope) {
  const { width, height, depth } = dimensions;
  const scale = Math.min(280 / ((width + depth) * .866), 164 / (height + (width + depth) * .5));
  const project = (x: number, y: number, z: number) =>
    [160 + (x - z) * .866 * scale, 94 - (y + (x + z) * .5) * scale] as const;
  const x = width / 2, y = height / 2, z = depth / 2;
  const vertices = [
    project(-x, -y, -z), project(x, -y, -z), project(x, -y, z), project(-x, -y, z),
    project(-x, y, -z), project(x, y, -z), project(x, y, z), project(-x, y, z),
  ];
  const polygon = (indexes: number[]) => indexes.map(i => vertices[i].join(",")).join(" ");
  return [polygon([0, 1, 5, 4]), polygon([0, 3, 7, 4]), polygon([4, 5, 6, 7])];
}
