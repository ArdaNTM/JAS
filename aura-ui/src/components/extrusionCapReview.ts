import { type Mesh, type Object3D } from "three";

const LIMIT = 25_000;
const COORDINATE_LIMIT = 1e6;
const EPS = 1e-6;
type Point = readonly [number, number, number];
export type ExtrusionCapReport = { areaBack: number; areaFront: number; depth: number; backTriangles: number; frontTriangles: number };

/** Measures an original single-mesh axial extrusion in its unscaled local coordinates. */
export function reviewExtrusionCaps(part: Object3D | undefined): ExtrusionCapReport | null {
  const mesh = part?.children[0] as Mesh | undefined;
  if (part?.children.length !== 1 || !mesh?.isMesh || mesh.children.length) return null;
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.index;
  const vertices = index?.count ?? position?.count ?? 0;
  if (!position || position.itemSize < 3 || !vertices || vertices % 3 || vertices / 3 > LIMIT) return null;
  const points: Point[] = [];
  let bottom = Infinity, top = -Infinity;
  for (let i = 0; i < vertices; i++) {
    const n = index?.getX(i) ?? i;
    if (!Number.isInteger(n) || n < 0 || n >= position.count) return null;
    const point = [position.getX(n), position.getY(n), position.getZ(n)] as const;
    if (!point.every(axis => Number.isFinite(axis) && Math.abs(axis) <= COORDINATE_LIMIT)) return null;
    points.push(point);
    bottom = Math.min(bottom, point[2]); top = Math.max(top, point[2]);
  }
  const depth = top - bottom;
  if (depth <= 2 * EPS || points.some(point => point[2] - bottom > EPS && top - point[2] > EPS)) return null;
  let areaBack = 0, areaFront = 0, backTriangles = 0, frontTriangles = 0;
  for (let i = 0; i < points.length; i += 3) {
    const [a, b, c] = points.slice(i, i + 3);
    const back = [a, b, c].every(point => point[2] - bottom <= EPS);
    const front = [a, b, c].every(point => top - point[2] <= EPS);
    if (!back && !front) continue;
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    if (area === 0) return null;
    if (back) { areaBack += area; backTriangles++; }
    else { areaFront += area; frontTriangles++; }
  }
  return backTriangles && frontTriangles ? { areaBack, areaFront, depth, backTriangles, frontTriangles } : null;
}
