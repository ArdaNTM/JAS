import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { recordGeometryRevision, type GeometryRevisionHistory } from "./geometryRevisionHistory.ts";

export const SHELF_FIELDS = ["width", "depth", "clearHeight", "thickness", "inset"] as const;
export type ShelfEdit = Readonly<Record<typeof SHELF_FIELDS[number], number>>;
export const SAMPLE_SHELF: ShelfEdit = Object.freeze({ width: 400, depth: 210, clearHeight: 105, thickness: 15, inset: 20 });
const PARTS = ["Tabla", "Sol destek", "Sağ destek"] as const;
type ShelfPart = Readonly<{ name: typeof PARTS[number]; center: readonly [number, number, number]; size: readonly [number, number, number] }>;
export type DeskShelf = Readonly<{ revision: "desk-shelf-v1"; dimensions: ShelfEdit; parts: readonly ShelfPart[]; opening: number }>;

export function designDeskShelf(input: ShelfEdit): DeskShelf | null {
  const { width, depth, clearHeight, thickness, inset } = input;
  const min = [100, 40, 20, 4, 0], max = [1600, 800, 700, 60, 300];
  if (!SHELF_FIELDS.every((field, i) => Number.isFinite(input[field]) && input[field] >= min[i] && input[field] <= max[i])) return null;
  const opening = width - 2 * (inset + thickness);
  if (opening < 20) return null;
  const supportX = width / 2 - inset - thickness / 2;
  const part = (name: ShelfPart["name"], center: ShelfPart["center"], size: ShelfPart["size"]): ShelfPart =>
    Object.freeze({ name, center: Object.freeze(center), size: Object.freeze(size) });
  return Object.freeze({ revision: "desk-shelf-v1", dimensions: Object.freeze({ width, depth, clearHeight, thickness, inset }),
    opening, parts: Object.freeze([
      part("Tabla", [0, clearHeight + thickness / 2, 0], [width, thickness, depth]),
      part("Sol destek", [-supportX, clearHeight / 2, 0], [thickness, clearHeight, depth]),
      part("Sağ destek", [supportX, clearHeight / 2, 0], [thickness, clearHeight, depth]),
    ]),
  });
}

/** Reject an invalid dimension transaction without changing the last reviewed geometry. */
export function reviewDeskShelfDimensions(history: GeometryRevisionHistory<DeskShelf>, input: ShelfEdit) {
  const validated = designDeskShelf(input);
  return validated && recordGeometryRevision(history, validated, (a, b) =>
    SHELF_FIELDS.every(field => a.dimensions[field] === b.dimensions[field]));
}

/** Illustrative geometry only; GLB coordinates in metres, with Y up. */
export function makeDeskShelf(draft: DeskShelf) {
  const assembly = new Group();
  assembly.name = "Temsili masa rafı";
  for (const { name, center, size } of draft.parts) {
    const mesh = new Mesh(new BoxGeometry(size[0] / 1000, size[1] / 1000, size[2] / 1000),
      new MeshStandardMaterial({ color: name === "Tabla" ? "#499cbd" : "#236587" }));
    mesh.name = name;
    mesh.position.set(center[0] / 1000, center[1] / 1000, center[2] / 1000);
    assembly.add(mesh);
  }
  return assembly;
}
