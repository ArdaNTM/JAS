export type ModelAxisPoint = readonly [number, number, number];
export type AssembledPartBox = Readonly<{ min: ModelAxisPoint; max: ModelAxisPoint }>;

export const PART_BOX_TOLERANCE = 0.001;
const MAX_MODEL_COORDINATE = 1e6;
const axes = [0, 1, 2] as const;

export function isValidPartBox(box: AssembledPartBox) {
  return axes.every(i => Number.isFinite(box.min[i]) && Number.isFinite(box.max[i])
    && Math.abs(box.min[i]) <= MAX_MODEL_COORDINATE && Math.abs(box.max[i]) <= MAX_MODEL_COORDINATE
    && box.min[i] <= box.max[i]);
}

export type CreativePartRelationship = Readonly<{
  kind: "separate" | "within-tolerance" | "overlap";
  gaps: ModelAxisPoint;
  boxDistance: number;
}>;

/** Compare captured assembled AABBs in a common model frame, never mesh surfaces. */
export function compareCreativePartBoxes(
  boxes: ReadonlyMap<string, AssembledPartBox>, firstId: string, secondId: string,
): CreativePartRelationship | null {
  if (!firstId || !secondId || firstId === secondId) return null;
  const first = boxes.get(firstId), second = boxes.get(secondId);
  if (!first || !second || !isValidPartBox(first) || !isValidPartBox(second)) return null;
  const signedOverlap = (axis: typeof axes[number]) =>
    Math.min(first.max[axis], second.max[axis]) - Math.max(first.min[axis], second.min[axis]);
  const x = signedOverlap(0), y = signedOverlap(1), z = signedOverlap(2);
  const gaps: ModelAxisPoint = [Math.max(0, -x), Math.max(0, -y), Math.max(0, -z)];
  const minOverlap = Math.min(x, y, z);
  const kind = minOverlap < -PART_BOX_TOLERANCE ? "separate"
    : minOverlap <= PART_BOX_TOLERANCE ? "within-tolerance" : "overlap";
  return { kind, gaps, boxDistance: Math.hypot(...gaps) };
}
