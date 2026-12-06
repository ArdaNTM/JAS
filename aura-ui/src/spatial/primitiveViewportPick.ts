import { primitivePartId, type PlanHistory } from "./localPrimitivePlan.ts";
import type { SvgPoint } from "./localGlbPreview.ts";

type ScreenTransform = Pick<DOMMatrixReadOnly, "a" | "b" | "c" | "d" | "e" | "f">;
type ProjectedPart = { id: string; points: readonly SvgPoint[] };
export type ViewportPick = { kind: "part"; id: string } | { kind: "ambiguous" | "miss" };
export type ViewportPress = { projection: readonly ProjectedPart[]; pointerId: number; point: SvgPoint };

function segmentDistanceSquared(p: SvgPoint, a: SvgPoint, b: SvgPoint) {
  const x = b[0] - a[0], y = b[1] - a[1];
  const length = x * x + y * y;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / length)) : 0;
  return (p[0] - a[0] - t * x) ** 2 + (p[1] - a[1] - t * y) ** 2;
}

/** Pick only within six CSS pixels of an actually drawn segment. Wireframes have
 * no occlusion order: when more than one part is near, never guess. */
export function pickPrimitiveWireframe(projected: readonly ProjectedPart[], screen: ScreenTransform | null, point: SvgPoint): ViewportPick {
  if (!screen || ![screen.a, screen.b, screen.c, screen.d, screen.e, screen.f, ...point].every(Number.isFinite)
      || Math.abs(screen.a * screen.d - screen.b * screen.c) < 1e-8) return { kind: "miss" };
  const transform = ([x, y]: SvgPoint): SvgPoint => [screen.a * x + screen.c * y + screen.e, screen.b * x + screen.d * y + screen.f];
  let hit: string | null = null;
  for (const part of projected) {
    for (let i = 0; i + 2 < part.points.length; i += 3) {
      const a = transform(part.points[i]), b = transform(part.points[i + 1]), c = transform(part.points[i + 2]);
      if (Math.min(segmentDistanceSquared(point, a, b), segmentDistanceSquared(point, b, c),
        segmentDistanceSquared(point, c, a)) > 36) continue;
      if (hit !== null && hit !== part.id) return { kind: "ambiguous" };
      hit = part.id;
      break;
    }
  }
  return hit === null ? { kind: "miss" } : { kind: "part", id: hit };
}

export function completeViewportPick(press: ViewportPress | null, projection: readonly ProjectedPart[], pointerId: number,
  screen: ScreenTransform | null, point: SvgPoint): ViewportPick {
  if (!press || press.projection !== projection || press.pointerId !== pointerId
      || Math.hypot(point[0] - press.point[0], point[1] - press.point[1]) > 5) return { kind: "miss" };
  return pickPrimitiveWireframe(projection, screen, point);
}

export type PrimitiveEditTarget = Readonly<{ revision: PlanHistory; id: string }>;

export function scopeViewportEditTarget(revision: PlanHistory, pick: ViewportPick): PrimitiveEditTarget | null {
  return pick.kind === "part" && revision.current?.some((_, index) => primitivePartId(index) === pick.id)
    ? { revision, id: pick.id } : null;
}

export function viewportEditPart(revision: PlanHistory, target: PrimitiveEditTarget | null): string {
  return target?.revision === revision
    ? scopeViewportEditTarget(revision, { kind: "part", id: target.id })?.id ?? "" : "";
}
