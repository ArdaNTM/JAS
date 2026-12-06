import { ExtrudeGeometry, Mesh, MeshStandardMaterial, Shape } from "three";

type Point = readonly [number, number]; // hundredths of a millimetre
export type ContourPlate = Readonly<{ points: readonly Point[]; thickness: number; areaMm2: number }>;
type PlateReview = Readonly<{ kind: "ready"; plate: ContourPlate }> | Readonly<{ kind: "format" | "outline" | "thickness" }>;

const decimal = "-?(?:0|[1-9][0-9]{0,2})(?:[,.][0-9]{1,2})?";
const pair = new RegExp(`^(${decimal}) *; *(${decimal})$`, "u");
const measure = new RegExp(`^${decimal}$`, "u");
const hundredths = (raw: string) => Math.round(Number(raw.replace(",", ".")) * 100);
const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const inside = (a: Point, b: Point, c: Point) => [0, 1].every(i =>
  c[i] >= Math.min(a[i], b[i]) && c[i] <= Math.max(a[i], b[i]));
function cuts(a: Point, b: Point, c: Point, d: Point) {
  const x = cross(a, b, c), y = cross(a, b, d), z = cross(c, d, a), w = cross(c, d, b);
  return x === 0 && inside(a, b, c) || y === 0 && inside(a, b, d)
    || z === 0 && inside(c, d, a) || w === 0 && inside(c, d, b)
    || Math.sign(x) * Math.sign(y) < 0 && Math.sign(z) * Math.sign(w) < 0;
}

/** Intentional, simple closed contour only; no repair by guessing, holes or external files. */
export function reviewContourPlate(raw: string, depth: string): PlateReview {
  if (raw.length > 360 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw.replace(/\r?\n/gu, ""))) return { kind: "format" };
  const cleanDepth = depth.trim();
  if (cleanDepth.length > 6 || !measure.test(cleanDepth)) return { kind: "thickness" };
  const thickness = hundredths(cleanDepth);
  if (thickness < 100 || thickness > 4000) return { kind: "thickness" };
  const rows = raw.trim().split(/\r?\n/u);
  if (rows.length < 3 || rows.length > 16) return { kind: "format" };
  const points: Point[] = [];
  for (const row of rows) {
    const [, x, y] = pair.exec(row.trim().replace(/−/gu, "-")) ?? [];
    if (!x || !y) return { kind: "format" };
    const point = [hundredths(x), hundredths(y)] as const;
    if (point.some(value => Math.abs(value) > 25000)) return { kind: "format" };
    points.push(point);
  }
  const n = points.length, pointAt = (i: number) => points[i % n];
  if (new Set(points.map(point => point.join(";"))).size !== n) return { kind: "outline" };
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pointAt(i), b = pointAt(i + 1);
    if (cross(a, b, pointAt(i + 2)) === 0) return { kind: "outline" };
    area += a[0] * b[1] - b[0] * a[1];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (cuts(a, b, pointAt(j), pointAt(j + 1))) return { kind: "outline" };
    }
  }
  const areaMm2 = Math.abs(area) / 20000;
  if (areaMm2 < 1) return { kind: "outline" };
  return { kind: "ready", plate: { points: area > 0 ? points : points.slice().reverse(), thickness, areaMm2 } };
}

export function makeContourPlate(plate: ContourPlate) {
  const outline = new Shape();
  const meters = ([x, y]: Point) => [x * .00001, y * .00001] as const;
  outline.moveTo(...meters(plate.points[0]));
  plate.points.slice(1).forEach(point => outline.lineTo(...meters(point)));
  outline.closePath();
  const model = new Mesh(new ExtrudeGeometry(outline, { depth: plate.thickness * .00001, bevelEnabled: false }),
    new MeshStandardMaterial({ color: 0x4b8af1 }));
  model.name = "Yerel dekoratif plaka";
  return model;
}
