import { type Mesh, type Object3D } from "three";

export const MESH_REVIEW_TRIANGLE_LIMIT = 25_000;
const SNAP_UNIT = 1e-6;
type Point = readonly [number, number, number];
type Edge = { uses: number; winding: number };
export type MeshReview =
  | { status: "missing" | "limited" }
  | { status: "measured"; meshes: number; triangles: number; invalid: number; collapsed: number;
      open: number; overShared: number; sameWinding: number };

const key = (point: Point) => point.map(axis => Math.round(axis / SNAP_UNIT)).join(",");
const zeroArea = ([a, b, c]: readonly Point[]) => {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
  const u = c[0] - a[0], v = c[1] - a[1], w = c[2] - a[2];
  return y * w - z * v === 0 && z * u - x * w === 0 && x * v - y * u === 0;
};

// Compare edges within each mesh, not across adjoining solids or transformed instances.
export function reviewCreativePartMesh(model: Object3D, partId: string): MeshReview {
  const part = model.children.find(child => child.name === partId);
  if (!part) return { status: "missing" };
  const meshes: Mesh[] = [];
  let triangles = 0;
  let invalid = 0;
  let limited = false;
  part.traverse(object => {
    if (limited) return;
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    if (meshes.length >= MESH_REVIEW_TRIANGLE_LIMIT) { limited = true; return; }
    meshes.push(mesh);
    const position = mesh.geometry.getAttribute("position");
    if (!position || position.itemSize < 3) { invalid++; return; }
    const size = mesh.geometry.index?.count ?? position.count;
    triangles += Math.floor(size / 3);
    if (size % 3) invalid++;
    if (triangles > MESH_REVIEW_TRIANGLE_LIMIT) limited = true;
  });
  if (limited) return { status: "limited" };
  if (!meshes.length) return { status: "missing" };

  let collapsed = 0, open = 0, overShared = 0, sameWinding = 0;
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position");
    if (!position || position.itemSize < 3) continue;
    const index = mesh.geometry.index;
    const count = index?.count ?? position.count;
    const edges = new Map<string, Edge>();
    for (let i = 0; i + 2 < count; i += 3) {
      const corners: Point[] = [];
      for (let offset = 0; offset < 3; offset++) {
        const vertex = index ? index.getX(i + offset) : i + offset;
        if (!Number.isInteger(vertex) || vertex < 0 || vertex >= position.count) break;
        const point = [position.getX(vertex), position.getY(vertex), position.getZ(vertex)] as const;
        if (!point.every(value => Number.isFinite(value) && Math.abs(value) <= 1e6)) break;
        corners.push(point);
      }
      if (corners.length !== 3) { invalid++; continue; }
      const ids = corners.map(key);
      if (new Set(ids).size < 3 || zeroArea(corners)) { collapsed++; continue; }
      for (let j = 0; j < 3; j++) {
        const from = ids[j], to = ids[(j + 1) % 3];
        const direction = from < to ? 1 : -1;
        const id = direction === 1 ? from + "|" + to : to + "|" + from;
        const existing = edges.get(id);
        if (existing) { existing.uses++; existing.winding += direction; }
        else edges.set(id, { uses: 1, winding: direction });
      }
    }
    for (const { uses, winding } of edges.values()) {
      if (uses === 1) open++;
      else if (uses > 2) overShared++;
      else if (winding !== 0) sameWinding++;
    }
  }
  return { status: "measured", meshes: meshes.length, triangles, invalid, collapsed, open, overShared, sameWinding };
}
