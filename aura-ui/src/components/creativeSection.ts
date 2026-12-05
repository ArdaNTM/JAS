import { Box3, Mesh, Vector3, type Object3D } from "three";

const LEVELS = [20, 35, 50, 65, 80] as const;
export const creativeSectionLevels = LEVELS;
const TRIANGLE_LIMIT = 40_000;

export function horizontalCreativeSection(model: Object3D, percentage: number) {
  if (!LEVELS.some(level => level === percentage)) return null;
  model.updateWorldMatrix(true, true);
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  if (bounds.isEmpty() || ![size.x, size.y, size.z].every(value => Number.isFinite(value) && value > 0)) return null;
  const height = bounds.min.y + size.y * percentage / 100;
  const epsilon = 1e-8 * Math.max(1, size.y);
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  const segments: [number, number, number, number][] = [];
  let triangles = 0, exceeded = false;
  model.traverse(object => {
    if (exceeded || !(object instanceof Mesh)) return;
    const positions = object.geometry.getAttribute("position");
    if (!positions) return;
    const index = object.geometry.index;
    const count = index?.count ?? positions.count;
    triangles += Math.floor(count / 3);
    if (triangles > TRIANGLE_LIMIT) { exceeded = true; return; }
    for (let i = 0; i + 2 < count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const vertex = index ? index.getX(i + j) : i + j;
        corners[j].fromBufferAttribute(positions, vertex).applyMatrix4(object.matrixWorld);
      }
      const offsets = corners.map(point => point.y - height);
      if (offsets.every(distance => Math.abs(distance) <= epsilon)) continue;
      const points: [number, number][] = [];
      function add(x: number, z: number) {
        if (!points.some(([px, pz]) => Math.hypot(x - px, z - pz) <= epsilon)) points.push([x, z]);
      }
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3, a = corners[j], b = corners[k], d = offsets[j], e = offsets[k];
        if (Math.abs(d) <= epsilon) add(a.x, a.z);
        if ((d < -epsilon && e > epsilon) || (d > epsilon && e < -epsilon)) {
          const t = d / (d - e);
          add(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
        }
      }
      if (points.length === 2) segments.push([...points[0], ...points[1]]);
    }
  });
  if (exceeded) return null;
  const pad = Math.max(size.x, size.z) * .06;
  return { height, segments, viewBox: [bounds.min.x - pad, bounds.min.z - pad, size.x + pad * 2, size.z + pad * 2] };
}
