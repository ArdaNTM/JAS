import { triangleSvgPath, type LocalGlbPart, type SvgPoint } from "./localGlbPreview.ts";

export const TURNTABLE_DURATION_MS = 1000;
const SIDES = 24;
const PHI = Math.PI * 2;
type Point = [number, number, number];

function part(label: string, points: Point[]): LocalGlbPart {
  return { label, points, totalTriangles: points.length / 3 };
}

const ring = (radius: number, y: number, index: number): Point =>
  [radius * Math.cos(index * PHI / SIDES), y, radius * Math.sin(index * PHI / SIDES)];

function roundTable(): LocalGlbPart {
  const mesh: Point[] = [];
  for (let i = 0; i < SIDES; i++) {
    const start = ring(1, 0, i), end = ring(1, 0, i + 1);
    const lowStart = ring(1, -.16, i), lowEnd = ring(1, -.16, i + 1);
    mesh.push([0, 0, 0], end, start, [0, -.16, 0], lowStart, lowEnd,
      start, end, lowStart, lowStart, end, lowEnd);
  }
  return part("Dairesel tabla", mesh);
}

function marker(label: string, x: number, z: number, h: number, w: number) {
  const points: Point[] = [
    [x - w, 0, z - w], [x + w, 0, z - w], [x + w, 0, z + w], [x - w, 0, z + w], [x, h, z],
  ];
  return part(label, [0, 1, 2, 0, 2, 3, 0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0].map(index => points[index]));
}

const table = roundTable();
const markers = [marker("Yüksek işaret", .55, 0, .48, .16), marker("Alçak işaret", -.26, -.28, .27, .12)];

/** Both markers turn about the same vertical pivot as the plain circular platform. */
export function decorativeTurntableFrame(positionMs: number) {
  if (!Number.isSafeInteger(positionMs) || positionMs < 0 || positionMs > TURNTABLE_DURATION_MS) return null;
  const yawDegrees = positionMs * 180 / TURNTABLE_DURATION_MS;
  const yaw = yawDegrees * Math.PI / 180;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const orient = ([x, y, z]: Point): Point => [x * cos + z * sin, y, -x * sin + z * cos];
  const parts = [table, ...markers].map(mesh => part(mesh.label, mesh.points.map(orient)));
  // A fixed camera prevents viewport fit/recentering as the geometry turns.
  const camera = 32 * Math.PI / 180, pitch = 29 * Math.PI / 180, scale = 54;
  const cy = Math.cos(camera), sy = Math.sin(camera), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const project = ([x, y, z]: Point): SvgPoint =>
    [160 + (x * cy + z * sy) * scale, 100 + (-y * cp + (-x * sy + z * cy) * sp) * scale];
  return { yawDegrees, parts, wireframes: parts.map(mesh => triangleSvgPath(mesh.points.map(project))) };
}
