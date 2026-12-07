import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from "three";

export const TRAVEL_LIMIT = 2.4;
const epsilon = 1e-8;
export type TravelCoordinate = readonly [number, number, number];
export type SolidBounds = Readonly<{ id: string; min: TravelCoordinate; max: TravelCoordinate }>;
export type TravelPath = Readonly<{ start: number; end: number; z: number }>;

export function parseFurnitureTravelCoordinate(text: string) {
  const clean = text.trim().replace(/^−/u, "-");
  if (clean.length > 10 || !/^-?\d(?:[.,]\d{1,2})?$/u.test(clean)) return null;
  const value = Number(clean.replace(",", "."));
  return Math.abs(value) <= TRAVEL_LIMIT ? value : null;
}

function validPath(path: TravelPath) {
  return [path.start, path.end, path.z].every(value => Number.isFinite(value) && Math.abs(value) <= TRAVEL_LIMIT) &&
    Math.abs(path.end - path.start) >= .01 - epsilon;
}

/** Dedicated axis-aligned solid components. This does not approximate arbitrary imported meshes. */
export function makeFurnitureTravel(x: number, z: number) {
  if (![x, z].every(value => Number.isFinite(value) && Math.abs(value) <= TRAVEL_LIMIT)) return null;
  const scene = new Group(), table = new Group(), chair = new Group();
  scene.name = "Masa ve sandalye maketi";
  table.name = "Masa";
  chair.name = "Sandalye";
  chair.position.set(x, 0, z);
  const wood = new MeshStandardMaterial({ color: "#b58b59" });
  const blue = new MeshStandardMaterial({ color: "#438ba9" });
  function add(parent: Group, id: string, size: TravelCoordinate, center: TravelCoordinate) {
    const mesh = new Mesh(new BoxGeometry(...size), parent === table ? wood : blue);
    mesh.name = id;
    mesh.userData.travelPart = id;
    mesh.position.set(...center);
    parent.add(mesh);
  }
  add(table, "Masa tablası", [1.4, .08, .84], [0, .76, 0]);
  add(chair, "Sandalye oturağı", [.48, .06, .44], [0, .46, 0]);
  add(chair, "Sandalye sırtı", [.48, .42, .07], [0, .67, .185]);
  for (const [i, [sx, sz]] of [[-1,-1], [-1,1], [1,-1], [1,1]].entries()) {
    add(table, `Masa ayağı ${i + 1}`, [.08, .72, .08], [sx * .58, .36, sz * .33]);
    add(chair, `Sandalye ayağı ${i + 1}`, [.06, .43, .06], [sx * .18, .215, sz * .16]);
  }
  scene.add(table, chair);
  return { scene, table, chair, dispose() {
    scene.traverse(object => { if ((object as Mesh).isMesh) (object as Mesh).geometry.dispose(); });
    wood.dispose();
    blue.dispose();
  } };
}

export function readSolidBounds(group: Object3D): SolidBounds[] | null {
  group.updateWorldMatrix(true, true);
  if (!group.children.length || group.children.length > 16) return null;
  const boxes: SolidBounds[] = [];
  const seen = new Set<string>();
  for (const node of group.children) {
    const id = node.userData.travelPart;
    const mesh = node as Mesh;
    if (!mesh.isMesh || mesh.geometry?.type !== "BoxGeometry" || typeof id !== "string" || seen.has(id)) return null;
    const axes = node.matrixWorld.elements;
    if ([1,2,4,6,8,9].some(i => Math.abs(axes[i]) > epsilon || !Number.isFinite(axes[i]))) return null;
    const box = new Box3().setFromObject(node, true);
    const min = [box.min.x, box.min.y, box.min.z] as const;
    const max = [box.max.x, box.max.y, box.max.z] as const;
    if (box.isEmpty() || min.some((lo, i) => !Number.isFinite(lo) || !Number.isFinite(max[i]) || max[i] - lo <= epsilon)) return null;
    seen.add(id);
    boxes.push({ id, min, max });
  }
  return boxes;
}

const depth = (a: SolidBounds, b: SolidBounds, i: number, offset = 0) =>
  Math.min(a.max[i] + offset, b.max[i]) - Math.max(a.min[i] + offset, b.min[i]);

type TravelInterval = Readonly<{ start: number; end: number }>;

function pairInterval(chair: SolidBounds, table: SolidBounds, dx: number) {
  if (depth(chair, table, 1) <= epsilon || depth(chair, table, 2) <= epsilon) return null;
  const a = (table.min[0] - chair.max[0]) / dx;
  const b = (table.max[0] - chair.min[0]) / dx;
  const start = Math.max(0, Math.min(a, b)), end = Math.min(1, Math.max(a, b));
  return end - start > epsilon ? { start, end } : null;
}

export function reviewFurnitureTravel(path: TravelPath) {
  if (!validPath(path)) return null;
  const fixture = makeFurnitureTravel(path.start, path.z);
  if (!fixture) return null;
  try {
    const chair = readSolidBounds(fixture.chair), table = readSolidBounds(fixture.table);
    if (!chair || !table) return null;
    const dx = path.end - path.start;
    const impacts = chair.flatMap(a => table.flatMap(b => {
      const interval = pairInterval(a, b, dx);
      return interval ? [{ ...interval, chair: a.id, table: b.id }] : [];
    })).sort((a, b) => a.start - b.start);
    const merged: TravelInterval[] = [];
    for (const pair of impacts) {
      const last = merged.at(-1);
      if (last && last.end >= pair.start - epsilon) merged[merged.length - 1] = {
        start: last.start, end: Math.max(last.end, pair.end),
      };
      else merged.push({ start: pair.start, end: pair.end });
    }
    return { path: { ...path }, chair, table, impacts, merged };
  } finally { fixture.dispose(); }
}
export type FurnitureTravelReview = NonNullable<ReturnType<typeof reviewFurnitureTravel>>;

export function sampleFurnitureTravel(review: FurnitureTravelReview, progress: number) {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) return null;
  const dx = (review.path.end - review.path.start) * progress;
  const contacts = review.chair.flatMap(a => review.table.flatMap(b => {
    const spans = [depth(a, b, 0, dx), depth(a, b, 1), depth(a, b, 2)];
    if (spans.some(value => value < -epsilon)) return [];
    return [{ chair: a.id, table: b.id, state: spans.every(value => value > epsilon) ? "overlap" as const : "contact" as const }];
  }));
  return { dx, x: review.path.start + dx, contacts,
    state: contacts.some(pair => pair.state === "overlap") ? "overlap" as const : contacts.length ? "contact" as const : "clear" as const };
}
