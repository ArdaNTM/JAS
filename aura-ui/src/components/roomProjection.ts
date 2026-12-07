import { Vector3, type Mesh, type Object3D } from "three";

export const ROOM_PROJECTION_GROUPS = [
  ["oda-zemin", "Zemin ve halı"],
  ["oda-duvar", "Duvar ve pencere"],
  ["oda-mobilya", "Mobilya ve yerleşim"],
  ["oda-aydinlatma", "Aydınlatma ve aksesuar"],
] as const;
export type RoomGroupId = typeof ROOM_PROJECTION_GROUPS[number][0];
export const ROOM_VIEWS = ["front", "side", "top"] as const;
export type RoomView = typeof ROOM_VIEWS[number];
export type PlanPoint = readonly [number, number];
type Point = readonly [number, number, number];
type Fragment = { id: string; group: RoomGroupId; points: Point[] };

/** Read the assembled authored model without changing its hierarchy, geometry or pose. */
export function readRoomProjection(model: Object3D) {
  model.updateWorldMatrix(true, true);
  const fragments: Fragment[] = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const vertices = new Vector3();
  let total = 0, invalid = false;
  const counts = ROOM_PROJECTION_GROUPS.map(([id, label]) => {
    const groups = model.children.filter(c => c.userData.roomProjectionGroup === id);
    let count = 0;
    if (groups.length !== 1) invalid = true;
    groups[0]?.traverse(object => {
      if (!(object as Mesh).isMesh || invalid) return;
      const geometry = (object as Mesh).geometry;
      const positions = geometry?.getAttribute("position");
      if (!positions || positions.itemSize !== 3 || positions.count < 3 || fragments.length >= 128 ||
        (total += positions.count) > 40_000) { invalid = true; return; }
      const points: Point[] = [];
      for (let i = 0; i < positions.count; i++) {
        vertices.set(positions.getX(i), positions.getY(i), positions.getZ(i)).applyMatrix4(object.matrixWorld);
        const point = [vertices.x, vertices.y, vertices.z] as const;
        if (point.some(n => !Number.isFinite(n) || Math.abs(n) > 1000)) { invalid = true; return; }
        point.forEach((value, axis) => {
          min[axis] = Math.min(min[axis], value);
          max[axis] = Math.max(max[axis], value);
        });
        points.push(point);
      }
      fragments.push({ id: id + ":" + (++count), group: id, points });
    });
    if (!count) invalid = true;
    return { id, label, count };
  });
  if (invalid || !fragments.length || model.children.length !== ROOM_PROJECTION_GROUPS.length) return null;
  const dimensions = max.map((value, i) => value - min[i]);
  if (dimensions.some(n => n <= 0)) return null;
  return { counts, fragments, dimensions, meshCount: fragments.length, vertexCount: total };
}
export type RoomProjection = NonNullable<ReturnType<typeof readRoomProjection>>;

const axes = {
  front: (p: Point): PlanPoint => [p[0], -p[1]],
  side: (p: Point): PlanPoint => [-p[2], -p[1]],
  top: (p: Point): PlanPoint => [p[0], p[2]],
};
const turn = (a: PlanPoint, b: PlanPoint, c: PlanPoint) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Convex envelopes for individual meshes, not a visibility/depth-buffer calculation. */
function outline(points: PlanPoint[]) {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  if (sorted.length <= 2) return sorted;
  function side(ordered: PlanPoint[]) {
    const hull: PlanPoint[] = [];
    for (const point of ordered) {
      while (hull.length >= 2 && turn(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
      hull.push(point);
    }
    return hull.slice(0, -1);
  }
  return [...side(sorted), ...side(sorted.toReversed())];
}

export function projectRoomView(snapshot: RoomProjection, view: RoomView) {
  const shapes = snapshot.fragments.map(({ id, group, points }) =>
    ({ id, group, outline: outline(points.map(axes[view])) }));
  const shown = shapes.flatMap(shape => shape.outline);
  const x = Math.min(...shown.map(p => p[0])), y = Math.min(...shown.map(p => p[1]));
  const width = Math.max(...shown.map(p => p[0])) - x, height = Math.max(...shown.map(p => p[1])) - y;
  return { shapes, x, y, width, height };
}
