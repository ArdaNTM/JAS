import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from "three";

export const MAX_CONTOUR_BYTES = 4096;
export const decorativeDepth = { shallow: .08, original: .14, raised: .22 } as const;
export type DecorativeDepth = keyof typeof decorativeDepth;
export function isDecorativeDepth(value: string): value is DecorativeDepth {
  return Object.hasOwn(decorativeDepth, value);
}
const MAX_VERTICES = 32;
type Point = readonly [number, number];
const invalid = () => new Error("3–32 ayrı tam sayı noktası olan, kendini kesmeyen bir JSON konturu seç.");
const turn = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const within = (value: number, a: number, b: number) => value >= Math.min(a,b) && value <= Math.max(a,b);
function intersects(a: Point, b: Point, c: Point, d: Point) {
  const x = turn(a,b,c), y = turn(a,b,d), u = turn(c,d,a), v = turn(c,d,b);
  const on = (q: Point, p: Point, r: Point) => within(q[0],p[0],r[0]) && within(q[1],p[1],r[1]);
  return (x === 0 && on(c,a,b)) || (y === 0 && on(d,a,b)) ||
    (u === 0 && on(a,c,d)) || (v === 0 && on(b,c,d)) ||
    (x * y < 0 && u * v < 0);
}

/** Closed by convention. No labels, units, attributes, URLs, markup, or executable content. */
export function parseDecorativeContour(bytes: Uint8Array): Point[] {
  if (!bytes.length || bytes.length > MAX_CONTOUR_BYTES) throw invalid();
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw invalid(); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid();
  if (Object.keys(raw).length !== 1 || !Object.hasOwn(raw, "points")) throw invalid();
  const values = (raw as { points: unknown }).points;
  if (!Array.isArray(values) || values.length < 3 || values.length > MAX_VERTICES) throw invalid();
  const points: Point[] = values.map(value => {
    if (!Array.isArray(value) || value.length !== 2 ||
      !value.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 1000)) throw invalid();
    return [value[0], value[1]];
  });
  const n = points.length;
  if (new Set(points.map(point => point.join(","))).size !== n) throw invalid();
  let twiceArea = 0;
  for (let i=0; i<n; i++) {
    const a=points[i], b=points[(i+1)%n], c=points[(i+2)%n];
    if (turn(a,b,c) === 0) throw invalid();
    twiceArea += a[0]*b[1]-b[0]*a[1];
    for (let j=i+2; j<n; j++) {
      if (i===0 && j===n-1) continue;
      if (intersects(a,b,points[j],points[(j+1)%n])) throw invalid();
    }
  }
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
  const edge=Math.max(x1-x0,y1-y0);
  if (!edge || Math.abs(twiceArea) < edge*edge*.04) throw invalid();
  const f=2/edge;
  return points.map(([x,y])=>[(x-(x0+x1)/2)*f,(y-(y0+y1)/2)*f]);
}

/** A single decorative surface; the preset depth has no real-world units. */
export function makeLocalDecorativeContour(bytes: Uint8Array, style: DecorativeDepth = "original") {
  if (!isDecorativeDepth(style)) throw new Error("Dekoratif derinlik seçeneği geçersiz.");
  const points = parseDecorativeContour(bytes);
  const shape = new Shape();
  shape.moveTo(...points[0]);
  for (const [x,y] of points.slice(1)) shape.lineTo(x,y);
  shape.closePath();
  const mesh = new Mesh(new ExtrudeGeometry(shape, { depth: decorativeDepth[style], bevelEnabled: false }),
    new MeshStandardMaterial({ color: 0x448bdb, metalness: .12, roughness: .65 }));
  mesh.name = "Dekoratif kontur";
  const model = new Group();
  model.add(mesh);
  return model;
}
