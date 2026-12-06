import { InstancedMesh, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";
import { makeCreativeScene } from "./creativeScenes.ts";
import { lampRenderStyle, type LampSceneState } from "./lampDesign.ts";

type Point = readonly [number, number];
type Profile = { points: Point[]; width: number; depth: number; area: number };
const STEP = 1e-6;
const MAX_TRIANGLES = 20_000;

/** Intersect actual transformed triangles with one horizontal plane. One simple closed loop only. */
export function horizontalMeshProfile(root: Object3D, y: number): Profile | null {
  if (!Number.isFinite(y)) return null;
  root.updateWorldMatrix(true, true);
  const links = new Map<string, Set<string>>();
  const points = new Map<string, Point>();
  let triangles = 0, invalid = false;
  function node(x: number, z: number) {
    const key = `${Math.round(x / STEP)},${Math.round(z / STEP)}`;
    if (!points.has(key)) points.set(key, [x, z]);
    return key;
  }
  root.traverse(object => {
    if (invalid || !(object instanceof Mesh)) return;
    if (object instanceof InstancedMesh || object instanceof SkinnedMesh || object.morphTargetInfluences?.some(Boolean)) { invalid = true; return; }
    const position = object.geometry.getAttribute("position"), index = object.geometry.index;
    const count = index?.count ?? position?.count ?? 0;
    triangles += count / 3;
    if (!position || position.itemSize !== 3 || !count || count % 3 || triangles > MAX_TRIANGLES) {
      invalid = true;
      return;
    }
    const corners = [new Vector3(), new Vector3(), new Vector3()];
    for (let k = 0; k < count; k += 3) {
      const offsets = corners.map((corner, o) => {
        corner.fromBufferAttribute(position, index?.getX(k + o) ?? k + o).applyMatrix4(object.matrixWorld);
        return corner.y - y;
      });
      if (corners.some(v => ![v.x, v.y, v.z].every(Number.isFinite)) ||
          offsets.some(h => Math.abs(h) <= STEP)) { invalid = true; return; }
      const hits: string[] = [];
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3;
        if ((offsets[a] < 0) === (offsets[b] < 0)) continue;
        const t = offsets[a] / (offsets[a] - offsets[b]);
        hits.push(node(corners[a].x + t * (corners[b].x - corners[a].x), corners[a].z + t * (corners[b].z - corners[a].z)));
      }
      if (!hits.length) continue;
      const [a, b] = hits;
      if (hits.length !== 2 || a === b || links.get(a)?.has(b)) { invalid = true; return; }
      if (!links.has(a)) links.set(a, new Set());
      if (!links.has(b)) links.set(b, new Set());
      links.get(a)!.add(b); links.get(b)!.add(a);
    }
  });
  const start = links.keys().next().value;
  if (invalid || start === undefined || [...links.values()].some(list => list.size !== 2)) return null;
  const order: Point[] = [];
  let previous: string | null = null, current = start;
  do {
    order.push(points.get(current)!);
    const next: string = [...links.get(current)!].find(key => key !== previous)!;
    previous = current; current = next;
  } while (current !== start && order.length < links.size);
  if (current !== start || order.length !== links.size || order.length < 3 || order.length > 256) return null;
  // No area claims for self-intersecting loops; overlapping/nested loops were already rejected.
  const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const between = (a: Point, b: Point, c: Point) =>
    c.every((v, axis) => v >= Math.min(a[axis], b[axis]) - STEP && v <= Math.max(a[axis], b[axis]) + STEP);
  const sign = (x: number) => Math.abs(x) <= STEP * STEP ? 0 : Math.sign(x);
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 2; j < order.length; j++) {
      if (i === 0 && j === order.length - 1) continue;
      const a = order[i], b = order[(i + 1) % order.length], c = order[j], d = order[(j + 1) % order.length];
      const ac = sign(turn(a, b, c)), ad = sign(turn(a, b, d)), ca = sign(turn(c, d, a)), cb = sign(turn(c, d, b));
      if ((ac * ad < 0 && ca * cb < 0) || (!ac && between(a, b, c)) || (!ad && between(a, b, d))
        || (!ca && between(c, d, a)) || (!cb && between(c, d, b))) return null;
    }
  }
  const area = Math.abs(order.reduce((sum, [x, z], i) => {
    const [nx, nz] = order[(i + 1) % order.length];
    return sum + x * nz - z * nx;
  }, 0)) / 2;
  const xs = order.map(p => p[0]), zs = order.map(p => p[1]);
  return area > STEP * STEP ? { points: order, area, width: Math.max(...xs) - Math.min(...xs), depth: Math.max(...zs) - Math.min(...zs) } : null;
}

const PLANES = [
  { id: "lamba-taban", name: "Taban", localY: -.84 },
  { id: "lamba-govde", name: "Gövde", localY: 0 },
  { id: "lamba-abajur", name: "Abajur", localY: .79 },
] as const;

export function readLampPlanes(root: Object3D, scale: number) {
  if (!Number.isFinite(scale) || scale < .5 || scale > 2) return null;
  const rows = PLANES.map(({ id, name, localY }) => ({ id, name, y: localY * scale, profile: horizontalMeshProfile(root, localY * scale) }));
  return rows.every(row => row.profile !== null)
    ? rows.map(row => ({ ...row, profile: row.profile! })) : null;
}

export function previewLampPlanes(title: string, state?: LampSceneState) {
  const style = lampRenderStyle(title, state);
  if (style.separated) return null;
  const root = makeCreativeScene("lamp-v1", title, undefined, undefined, state);
  const materials = new Set<Mesh["material"]>();
  try { return readLampPlanes(root, style.scale); }
  finally {
    root.traverse(object => {
      if (object instanceof Mesh) { object.geometry.dispose(); materials.add(object.material); }
    });
    for (const material of materials) for (const item of Array.isArray(material) ? material : [material]) item.dispose();
  }
}
