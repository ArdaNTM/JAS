import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { recordGeometryRevision, startGeometryHistory, type GeometryRevisionHistory } from "./geometryRevisionHistory.ts";

type XYZ = readonly [number, number, number];
type Part = Readonly<{ id: string; label: string; center: XYZ; size: XYZ; removable: boolean }>;
const part = (id: string, label: string, center: XYZ, size: XYZ, removable = false): Part =>
  Object.freeze({ id, label, center: Object.freeze(center), size: Object.freeze(size), removable });
export const BOOKSHELF_PARTS = Object.freeze([
  part("sol-yan", "Sol yanlık", [-86, 90, 0], [8, 180, 90]),
  part("sag-yan", "Sağ yanlık", [86, 90, 0], [8, 180, 90]),
  part("ust-tabla", "Üst tabla", [0, 176, 0], [164, 8, 90]),
  part("alt-raf", "Alt raf", [0, 36, 0], [164, 8, 90], true),
  part("orta-raf", "Orta raf", [0, 90, 0], [164, 8, 90], true),
  part("ust-raf", "Üst raf", [0, 144, 0], [164, 8, 90], true),
]);
export type Bookshelf = readonly Part[];
type History = GeometryRevisionHistory<Bookshelf>;
export type ShelfRemoval = Readonly<{ base: History; removed: Part; without: Bookshelf }>;

export function startBoxedBookshelf(): History {
  return recordGeometryRevision(startGeometryHistory<Bookshelf>(), BOOKSHELF_PARTS, Object.is);
}

export function previewShelfRemoval(base: History, id: string): ShelfRemoval | null {
  const removed = base.current?.find(entry => entry.id === id);
  if (!removed?.removable || !base.current) return null;
  return Object.freeze({ base, removed, without: Object.freeze(base.current.filter(entry => entry !== removed)) });
}

export function applyShelfRemoval(history: History, preview: ShelfRemoval): History {
  if (preview.base !== history) return history;
  const checked = previewShelfRemoval(history, preview.removed.id);
  return checked ? recordGeometryRevision(history, checked.without, Object.is) : history;
}

/** All panels have authored semantic IDs; list order never decides identity. */
export function makeBoxedBookshelf(parts: Bookshelf) {
  const assembly = new Group();
  assembly.name = "Kutulu kitap rafı";
  for (const { id, label, center, size, removable } of parts) {
    const mesh = new Mesh(new BoxGeometry(size[0] / 1000, size[1] / 1000, size[2] / 1000),
      new MeshStandardMaterial({ color: removable ? "#4c9ebd" : "#25495e" }));
    mesh.name = label;
    mesh.userData.bookshelfPartId = id;
    mesh.position.set(center[0] / 1000, center[1] / 1000, center[2] / 1000);
    assembly.add(mesh);
  }
  return assembly;
}
