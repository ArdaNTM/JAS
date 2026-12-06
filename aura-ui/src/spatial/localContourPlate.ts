import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Path, Shape, ShapeUtils, Vector2 } from "three";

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

export type PerforatedContourPlate = ContourPlate & Readonly<{
  holes: readonly [readonly Point[], readonly Point[]];
}>;
type PerforatedReview = Readonly<{ kind: "ready"; plate: PerforatedContourPlate }>
  | Readonly<{ kind: "outer" | "first-hole" | "second-hole" | "placement" | "thickness" }>;

function ringCrosses(a: readonly Point[], b: readonly Point[]): boolean {
  return a.some((point, i) => b.some((other, j) => cuts(point, a[(i + 1) % a.length],
    other, b[(j + 1) % b.length])));
}

function contains(ring: readonly Point[], [x, y]: Point): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** All three rings are simple and bounded; holes are strictly interior and disjoint. */
export function reviewPerforatedContourPlate(outer: string, firstHole: string, secondHole: string, depth: string): PerforatedReview {
  const boundary = reviewContourPlate(outer, depth);
  if (boundary.kind === "thickness") return { kind: "thickness" };
  if (boundary.kind !== "ready") return { kind: "outer" };
  const first = reviewContourPlate(firstHole, depth);
  if (first.kind !== "ready") return { kind: "first-hole" };
  const second = reviewContourPlate(secondHole, depth);
  if (second.kind !== "ready") return { kind: "second-hole" };
  const edges = boundary.plate.points, a = first.plate.points, b = second.plate.points;
  const areaMm2 = boundary.plate.areaMm2 - first.plate.areaMm2 - second.plate.areaMm2;
  if (areaMm2 < 1 || ringCrosses(edges, a) || ringCrosses(edges, b) ||
      !contains(edges, a[0]) || !contains(edges, b[0]) || ringCrosses(a, b) || contains(a, b[0]) || contains(b, a[0])) {
    return { kind: "placement" };
  }
  return { kind: "ready", plate: { ...boundary.plate, areaMm2, holes: [a, b] } };
}

function appendRing(path: Path, points: readonly Point[]) {
  const meters = ([x, y]: Point) => [x * .00001, y * .00001] as const;
  path.moveTo(...meters(points[0]));
  points.slice(1).forEach(point => path.lineTo(...meters(point)));
  path.closePath();
}

function plateMesh(plate: ContourPlate, holes: readonly (readonly Point[])[], name: string) {
  const outline = new Shape();
  appendRing(outline, plate.points);
  for (const ring of holes) {
    const path = new Path();
    appendRing(path, ring.slice().reverse());
    outline.holes.push(path);
  }
  const model = new Mesh(new ExtrudeGeometry(outline, { depth: plate.thickness * .00001, bevelEnabled: false }),
    new MeshStandardMaterial({ color: 0x4b8af1 }));
  model.name = name;
  return model;
}

export function makeContourPlate(plate: ContourPlate) {
  return plateMesh(plate, [], "Yerel dekoratif plaka");
}

export function makePerforatedContourPlate(plate: PerforatedContourPlate) {
  const edges = [plate.points, ...plate.holes.map(ring => ring.slice().reverse())];
  const points = edges.flat();
  const vectors = edges.map(ring => ring.map(([x, y]) => new Vector2(x, y)));
  const triangles = ShapeUtils.triangulateShape(vectors[0], vectors.slice(1));
  const coords: number[] = [];
  const thickness = plate.thickness;
  const face = (a: Point, b: Point, c: Point, z: number) => {
    coords.push(a[0] * .00001, a[1] * .00001, z * .00001,
      b[0] * .00001, b[1] * .00001, z * .00001,
      c[0] * .00001, c[1] * .00001, z * .00001);
  };
  const cap = (a: Point, b: Point, c: Point) => { face(a, b, c, thickness); face(c, b, a, 0); };
  for (const [i, j, k] of triangles) {
    const a = points[i];
    let b = points[j], c = points[k];
    if (cross(a, b, c) < 0) [b, c] = [c, b];
    const corners = [a, b, c];
    // The triangulator may omit an exactly collinear bridge corner from a cap
    // edge while keeping it in the wall. Split there to remove that T-junction.
    const boundary = corners.flatMap((start, index) => {
      const stop = corners[(index + 1) % corners.length];
      const deltaX = stop[0] - start[0], deltaY = stop[1] - start[1];
      const along = (p: Point) => (p[0] - start[0]) * deltaX + (p[1] - start[1]) * deltaY;
      return [start, ...points.filter(p => p !== start && p !== stop && cross(start, stop, p) === 0 && inside(start, stop, p))
        .sort((left, right) => along(left) - along(right))];
    });
    if (boundary.length === 3) { cap(a, b, c); continue; }
    const center = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3] as const;
    for (let n = 0; n < boundary.length; n++) cap(center, boundary[n], boundary[(n + 1) % boundary.length]);
  }
  for (const ring of edges) {
    ring.forEach(([ax, ay], index) => {
      const [bx, by] = ring[(index + 1) % ring.length];
      const a = [ax * .00001, ay * .00001], b = [bx * .00001, by * .00001], z = thickness * .00001;
      coords.push(...a, 0, ...b, 0, ...b, z, ...a, 0, ...b, z, ...a, z);
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(coords, 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: 0x4b8af1 }));
  mesh.name = "İki delikli dekoratif plaka";
  return mesh;
}
