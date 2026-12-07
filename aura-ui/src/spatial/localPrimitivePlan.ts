import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from "three";

const palette = {
  mavi: "#4b8af1", sarı: "#ecc743", yeşil: "#58c791", kırmızı: "#ec6b6b",
} as const;
type Color = keyof typeof palette;
type Triple = readonly [number, number, number];
type Part = Readonly<{ kind: "kutu" | "silindir"; color: Color; dimensions: Triple; center: Triple }>;
export type PrimitivePlan = readonly Part[];
export type PlanHistory = Readonly<{ current: PrimitivePlan | null; past: readonly (PrimitivePlan | null)[] }>;
export type PlanReview = Readonly<{ base: PlanHistory; next: PrimitivePlan }>;
export const emptyPlanHistory = (): PlanHistory => ({ current: null, past: [] });

const number = "-?(?:0|[1-9][0-9]{0,2})(?:[,.][0-9]{1,2})?";
const pair = `(${number})\\s*[x×]\\s*(${number})`;
const triple = `${pair}\\s*[x×]\\s*(${number})`;
const row = new RegExp(`^(mavi|sarı|yeşil|kırmızı) (kutu|silindir) ${pair}(?:\\s*[x×]\\s*(${number}))? mm; merkez ${triple} mm$`, "u");
const mm = (value: string) => Number(value.replace(",", "."));

export function reviewPrimitivePlan(base: PlanHistory, raw: string): PlanReview | null {
  if (!raw || raw.length > 420) return null;
  const lines = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().split(/\r?\n/u);
  if (lines.length < 2 || lines.length > 4) return null;
  const next: Part[] = [];
  for (const line of lines) {
    const [, color, kind, u, v, w, x, y, z] = row.exec(line.trim()) ?? [];
    if (!color || (kind === "kutu") !== Boolean(w)) return null;
    const dimensions: Triple = [mm(u), mm(v), w ? mm(w) : mm(u)];
    const center: Triple = [mm(x), mm(y), mm(z)];
    const part = { kind, color, dimensions, center } as Part;
    if (!fitsPrimitivePlan(part, next)) return null;
    next.push(part);
  }
  return { base, next };
}

function fitsPrimitivePlan(part: Part, others: readonly Part[]) {
  const { dimensions, center } = part;
  return dimensions.every(value => value >= 2 && value <= 200)
    && center.every(value => Math.abs(value) <= 250)
    && !others.some(other => other.dimensions.every((size, i) =>
      Math.abs(other.center[i] - center[i]) < (size + dimensions[i]) / 2 - 1e-8));
}

/** Slot identity is stable for edits, undo and ordered project round trips. */
export function primitivePartId(index: number) { return `parca-${index + 1}`; }

const revision = new RegExp(
  `^(genişlik|genişliğini|yükseklik|yüksekliğini|derinlik|derinliğini|çap|çapını|[xyz] merkezi(?:ni)?) (${number}) (?:mm|milimetre)(?: (?:yap|ayarla))?$`, "u",
);
const positionRevision = /^(?:merkez|merkezini) (.+?) (?:mm|milimetre)(?: (?:yap|ayarla))?$/u;
const coordinate = new RegExp(`^${number}$`, "u");

function parsePrimitiveCenter(values: readonly string[]): Triple | null {
  if (values.length !== 3) return null;
  const clean = values.map(value => value.trim().replace(/^−/u, "-"));
  if (!clean.every(value => coordinate.test(value))) return null;
  const [x, y, z] = clean.map(mm);
  return [x, y, z].every(value => Math.abs(value) <= 250) ? [x, y, z] : null;
}

const typedFields = new Map([
  ["genişliğini", "genişlik"], ["yüksekliğini", "yükseklik"],
  ["derinliğini", "derinlik"], ["çapını", "çap"],
  ["x merkezini", "x merkezi"], ["y merkezini", "y merkezi"], ["z merkezini", "z merkezi"],
]);

export function reviewPrimitivePart(base: PlanHistory, id: string, raw: string): PlanReview | null {
  const current = base.current;
  if (!current || !raw || raw.length > 64 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
  const index = current.findIndex((_, i) => primitivePartId(i) === id);
  if (index < 0) return null;
  const part = current[index];
  const clean = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim();
  const placement = positionRevision.exec(clean);
  if (placement) {
    const center = parsePrimitiveCenter(placement[1].split(/[x×]/u));
    if (!center || center.every((value, axis) => value === part.center[axis])) return null;
    return replacePrimitivePart(base, current, index, { ...part, center });
  }
  const [, fieldText, input] = revision.exec(clean) ?? [];
  if (!fieldText || !input) return null;
  const field = typedFields.get(fieldText) ?? fieldText;
  const value = mm(input);
  const dimensions: [number, number, number] = [...part.dimensions];
  const center: [number, number, number] = [...part.center];
  if (field.endsWith(" merkezi")) {
    const axis = "xyz".indexOf(field[0]);
    if (center[axis] === value) return null;
    center[axis] = value;
  } else {
    if ((part.kind === "kutu" && field === "çap")
      || (part.kind === "silindir" && ["genişlik", "derinlik"].includes(field))) return null;
    const axis = field === "yükseklik" ? 1 : field === "derinlik" ? 2 : 0;
    if (dimensions[axis] === value) return null;
    dimensions[axis] = value;
    if (field === "çap") dimensions[2] = value;
  }
  return replacePrimitivePart(base, current, index, { ...part, dimensions, center });
}

function replacePrimitivePart(base: PlanHistory, current: PrimitivePlan, index: number, edited: Part): PlanReview | null {
  if (!fitsPrimitivePlan(edited, current.filter((_, i) => i !== index))) return null;
  return { base, next: current.map((item, i) => i === index ? edited : item) };
}

export const ANCHOR_RESIZE_AXES = ["X", "Y", "Z"] as const;
type ResizeAxis = typeof ANCHOR_RESIZE_AXES[number];
type AnchorSide = "min" | "max";
export type AnchorResizeReview =
  | { kind: "ready"; plan: PlanReview; id: string; axis: ResizeAxis; side: AnchorSide;
      fixedMm: number; oldMovingMm: number; newMovingMm: number; oldLengthMm: number; newLengthMm: number }
  | { kind: "selection" | "length" | "unchanged" | "precision" | "bounds" | "overlap" };

/** Resize one axis-aligned box from an explicitly retained face in model coordinates. */
export function reviewPrimitiveAnchoredResize(base: PlanHistory, id: string, rawAxis: string,
  side: string, rawLength: string): AnchorResizeReview {
  const current = base.current;
  const index = current?.findIndex((_, i) => primitivePartId(i) === id) ?? -1;
  const axis = ANCHOR_RESIZE_AXES.findIndex(item => item === rawAxis);
  const part = current?.[index];
  if (!current || part?.kind !== "kutu" || axis < 0 || (side !== "min" && side !== "max")) return { kind: "selection" };
  const clean = rawLength.trim();
  if (!coordinate.test(clean)) return { kind: "length" };
  const newLengthMm = mm(clean);
  if (newLengthMm < 2 || newLengthMm > 200) return { kind: "length" };
  const oldLengthMm = part.dimensions[axis];
  if (newLengthMm === oldLengthMm) return { kind: "unchanged" };

  // Double integer hundredths can represent an old face on a half step exactly.
  // Never move the retained plane by silently rounding the new center.
  const centi = (value: number) => Math.round(value * 100);
  const sign = side === "min" ? -1 : 1;
  const fixed2 = 2 * centi(part.center[axis]) + sign * centi(oldLengthMm);
  const newCenter2 = fixed2 - sign * centi(newLengthMm);
  if (newCenter2 % 2 !== 0) return { kind: "precision" };
  if (Math.abs(newCenter2) > 50000) return { kind: "bounds" };
  const dimensions: [number, number, number] = [...part.dimensions];
  const center: [number, number, number] = [...part.center];
  center[axis] = newCenter2 / 200;
  dimensions[axis] = newLengthMm;
  const plan = replacePrimitivePart(base, current, index, { ...part, dimensions, center });
  return plan ? { kind: "ready", plan, id, axis: ANCHOR_RESIZE_AXES[axis], side,
    fixedMm: fixed2 / 200, oldMovingMm: (fixed2 - sign * 2 * centi(oldLengthMm)) / 200,
    newMovingMm: (fixed2 - sign * 2 * centi(newLengthMm)) / 200,
    oldLengthMm, newLengthMm } : { kind: "overlap" };
}

export type DuplicatePartReview = Readonly<{ kind: "ready"; plan: PlanReview; newId: string }>
  | Readonly<{ kind: "part" | "limit" | "position" | "overlap" }>;

/** Append a copy at an explicit model-space point. Existing slot IDs and parts are unchanged. */
export function reviewPrimitiveDuplicate(base: PlanHistory, id: string, xyz: readonly [string, string, string]): DuplicatePartReview {
  const current = base.current;
  const source = current?.find((_, i) => primitivePartId(i) === id);
  if (!current || !source) return { kind: "part" };
  if (current.length >= 4) return { kind: "limit" };
  const center = parsePrimitiveCenter(xyz);
  if (!center) return { kind: "position" };
  const copy: Part = { ...source, center };
  if (!fitsPrimitivePlan(copy, current)) return { kind: "overlap" };
  return { kind: "ready", plan: { base, next: [...current, copy] }, newId: primitivePartId(current.length) };
}

export type BaseRowReview = Readonly<{
  kind: "ready"; plan: PlanReview; baseId: string; alignedIds: readonly string[]; gapMm: number;
}> | Readonly<{ kind: "selection" | "gap" | "fit" | "precision" | "bounds" | "no-change" }>;

/** Stage one atomic, non-persistent placement constraint over authored slot IDs. */
export function reviewPrimitiveBaseRow(base: PlanHistory, baseId: string, rawGap: string): BaseRowReview {
  const current = base.current;
  const baseIndex = current?.findIndex((_, i) => primitivePartId(i) === baseId) ?? -1;
  if (!current || current.length !== 4 || baseIndex < 0 || current[baseIndex].kind !== "kutu") return { kind: "selection" };
  const clean = rawGap.trim();
  if (!coordinate.test(clean)) return { kind: "gap" };
  const gap = Math.round(mm(clean) * 100);
  if (gap < 0 || gap > 5000) return { kind: "gap" };

  const centi = (value: number) => Math.round(value * 100);
  const ground = current[baseIndex];
  const placed = current.map((item, index) => ({ item, index })).filter(({ index }) => index !== baseIndex);
  const span = placed.reduce((sum, { item }) => sum + centi(item.dimensions[0]), 0) + gap * (placed.length - 1);
  if (span > centi(ground.dimensions[0]) || placed.some(({ item }) => centi(item.dimensions[2]) > centi(ground.dimensions[2]))) return { kind: "fit" };

  // Double integer hundredths allow exact face intervals without silently rounding contact.
  let edge2 = 2 * centi(ground.center[0]) - span;
  const next = [...current];
  for (const { item, index } of placed) {
    const width = centi(item.dimensions[0]);
    const x2 = edge2 + width;
    const y2 = 2 * centi(ground.center[1]) + centi(ground.dimensions[1]) + centi(item.dimensions[1]);
    if (x2 % 2 !== 0 || y2 % 2 !== 0) return { kind: "precision" };
    next[index] = { ...item, center: [x2 / 200, y2 / 200, ground.center[2]] };
    edge2 += 2 * (width + gap);
  }
  if (next.some((item, i) => !fitsPrimitivePlan(item, next.filter((_, n) => n !== i)))) return { kind: "bounds" };
  if (next.every((item, i) => item.center.every((value, axis) => value === current[i].center[axis]))) return { kind: "no-change" };
  return { kind: "ready", plan: { base, next }, baseId, alignedIds: placed.map(({ index }) => primitivePartId(index)), gapMm: gap / 100 };
}

export const PRIMITIVE_AXES = ["X", "Y", "Z"] as const;
export type PrimitiveAxis = typeof PRIMITIVE_AXES[number];
export type QuarterTurnReview =
  | { kind: "ready"; plan: PlanReview; id: string; axis: PrimitiveAxis; before: Triple; after: Triple }
  | { kind: "selection" | "unchanged" | "overlap" };

/** A centered quarter-turn of an unlabeled rectangular solid swaps the two orthogonal extents. */
export function reviewPrimitiveQuarterTurn(base: PlanHistory, id: string, rawAxis: string): QuarterTurnReview {
  const current = base.current;
  const index = current?.findIndex((_, i) => primitivePartId(i) === id) ?? -1;
  const fixed = PRIMITIVE_AXES.findIndex(axis => axis === rawAxis);
  if (!current || index < 0 || current[index].kind !== "kutu" || fixed < 0) return { kind: "selection" };
  const part = current[index];
  const [a, b] = [0, 1, 2].filter(axis => axis !== fixed);
  const dimensions: [number, number, number] = [...part.dimensions];
  if (dimensions[a] === dimensions[b]) return { kind: "unchanged" };
  [dimensions[a], dimensions[b]] = [dimensions[b], dimensions[a]];
  const plan = replacePrimitivePart(base, current, index, { ...part, dimensions });
  return plan ? { kind: "ready", plan, id, axis: PRIMITIVE_AXES[fixed], before: part.dimensions, after: dimensions }
    : { kind: "overlap" };
}

export type AxisOffsetReview =
  | { kind: "ready"; plan: PlanReview; id: string; axis: PrimitiveAxis; offsetMm: number; oldMm: number; newMm: number }
  | { kind: "selection" | "offset" | "unchanged" | "bounds" | "overlap" };

/** Translate one center on an explicit model axis, preserving its other coordinates and geometry. */
export function reviewPrimitiveAxisOffset(base: PlanHistory, id: string, rawAxis: string,
  rawOffset: string): AxisOffsetReview {
  const current = base.current;
  const index = current?.findIndex((_, i) => primitivePartId(i) === id) ?? -1;
  const axis = PRIMITIVE_AXES.findIndex(item => item === rawAxis);
  if (!current || index < 0 || axis < 0) return { kind: "selection" };
  const clean = rawOffset.trim().replace(/^−/u, "-").replace(/^\+(?=[0-9])/u, "");
  if (!coordinate.test(clean)) return { kind: "offset" };
  const offsetMm = mm(clean);
  if (!offsetMm) return { kind: "unchanged" };
  const part = current[index];
  const oldMm = part.center[axis];
  const sum = Math.round(oldMm * 100) + Math.round(offsetMm * 100);
  if (Math.abs(sum) > 25000) return { kind: "bounds" };
  const newMm = sum / 100;
  const center: [number, number, number] = [...part.center];
  center[axis] = newMm;
  const plan = replacePrimitivePart(base, current, index, { ...part, center });
  return plan ? { kind: "ready", plan, id, axis: PRIMITIVE_AXES[axis], offsetMm, oldMm, newMm } : { kind: "overlap" };
}

export type MirrorCopyReview = Readonly<{
  kind: "ready"; plan: PlanReview; sourceId: string; referenceId: string;
  newId: string; axis: PrimitiveAxis; planeMm: number; oldMm: number; newMm: number;
}> | Readonly<{ kind: "selection" | "limit" | "same-position" | "bounds" | "overlap" }>;

/** Mirror the center of an axis-symmetric authored part; no linked relation or negative scale. */
export function reviewPrimitiveMirrorCopy(base: PlanHistory, sourceId: string, referenceId: string,
  axis: string): MirrorCopyReview {
  const current = base.current;
  const source = current?.find((_, i) => primitivePartId(i) === sourceId);
  const reference = current?.find((_, i) => primitivePartId(i) === referenceId);
  const index = PRIMITIVE_AXES.findIndex(item => item === axis);
  if (!current || !source || !reference || sourceId === referenceId || index < 0) return { kind: "selection" };
  if (current.length >= 4) return { kind: "limit" };
  const oldMm = source.center[index], planeMm = reference.center[index];
  const centi = (value: number) => Math.round(value * 100);
  const position = 2 * centi(planeMm) - centi(oldMm);
  if (position === centi(oldMm)) return { kind: "same-position" };
  if (Math.abs(position) > 25000) return { kind: "bounds" };
  const newMm = position / 100;
  const center: [number, number, number] = [...source.center];
  center[index] = newMm;
  const copy = { ...source, center };
  if (!fitsPrimitivePlan(copy, current)) return { kind: "overlap" };
  return { kind: "ready", plan: { base, next: [...current, copy] }, sourceId, referenceId,
    newId: primitivePartId(current.length), axis: PRIMITIVE_AXES[index], planeMm, oldMm, newMm };
}

export type FaceGapSide = "positive" | "negative";
export type FaceGapReview = Readonly<{
  kind: "ready"; plan: PlanReview; movingId: string; referenceId: string;
  axis: PrimitiveAxis; side: FaceGapSide; gapMm: number; oldMm: number; newMm: number;
}> | Readonly<{ kind: "selection" | "gap" | "not-facing" | "precision" | "bounds" | "overlap" | "no-change" }>;

/** Stage only one translation between facing, axis-aligned box faces; no persistent mate or path solver. */
export function reviewPrimitiveFaceGap(base: PlanHistory, movingId: string, referenceId: string, axis: string,
  side: string, rawGap: string): FaceGapReview {
  const current = base.current;
  const movingIndex = current?.findIndex((_, i) => primitivePartId(i) === movingId) ?? -1;
  const referenceIndex = current?.findIndex((_, i) => primitivePartId(i) === referenceId) ?? -1;
  const axisIndex = PRIMITIVE_AXES.findIndex(item => item === axis);
  const moving = current?.[movingIndex], reference = current?.[referenceIndex];
  if (!current || moving?.kind !== "kutu" || reference?.kind !== "kutu" || movingIndex === referenceIndex
    || axisIndex < 0 || (side !== "positive" && side !== "negative")) return { kind: "selection" };
  const clean = rawGap.trim();
  if (!coordinate.test(clean)) return { kind: "gap" };
  const centi = (value: number) => Math.round(value * 100);
  const gap = centi(mm(clean));
  if (gap < 0 || gap > 5000) return { kind: "gap" };

  if (moving.center.some((value, i) => i !== axisIndex &&
      2 * Math.abs(centi(value) - centi(reference.center[i])) >= centi(moving.dimensions[i]) + centi(reference.dimensions[i]))) {
    return { kind: "not-facing" };
  }
  const direction = side === "positive" ? 1 : -1;
  const newCenter2 = 2 * centi(reference.center[axisIndex])
    + direction * (centi(moving.dimensions[axisIndex]) + centi(reference.dimensions[axisIndex]) + 2 * gap);
  if (newCenter2 % 2 !== 0) return { kind: "precision" };
  if (Math.abs(newCenter2) > 50000) return { kind: "bounds" };
  const newMm = newCenter2 / 200;
  const oldMm = moving.center[axisIndex];
  if (newMm === oldMm) return { kind: "no-change" };
  const center: [number, number, number] = [...moving.center];
  center[axisIndex] = newMm;
  const plan = replacePrimitivePart(base, current, movingIndex, { ...moving, center });
  return plan ? { kind: "ready", plan, movingId, referenceId, axis: PRIMITIVE_AXES[axisIndex],
    side, gapMm: gap / 100, oldMm, newMm } : { kind: "overlap" };
}

/** Starting values only, valid on the exact locally applied placement. Never resize or create a constraint. */
export function anchorFromAppliedFaceGap(history: PlanHistory, review: Extract<FaceGapReview, {kind: "ready"}>) {
  if (history.current !== review.plan.next || history.past[0] !== review.plan.base.current) return null;
  return { axis: review.axis, side: review.side === "positive" ? "min" : "max", length: "" };
}

export function applyPrimitivePlan(history: PlanHistory, review: PlanReview): PlanHistory {
  return review.base === history ? { current: review.next, past: [history.current, ...history.past].slice(0, 8) } : history;
}

export function undoPrimitivePlan(history: PlanHistory): PlanHistory {
  return history.past.length ? { current: history.past[0], past: history.past.slice(1) } : history;
}

export function primitiveColor(part: Part) { return palette[part.color]; }

export function makePrimitivePlan(parts: PrimitivePlan): Group {
  const group = new Group();
  group.name = "Yerel geometrik kompozisyon";
  parts.forEach((part, index) => {
    const [x, y, z] = part.dimensions.map(value => value / 1000);
    const geometry = part.kind === "kutu" ? new BoxGeometry(x, y, z) : new CylinderGeometry(x / 2, x / 2, y, 32);
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: primitiveColor(part) }));
    mesh.userData.primitivePartId = primitivePartId(index);
    mesh.name = `Parça ${index + 1} · ${part.color} ${part.kind}`;
    mesh.position.set(...part.center.map(value => value / 1000) as [number, number, number]);
    group.add(mesh);
  });
  return group;
}
