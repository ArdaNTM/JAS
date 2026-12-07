import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { recordGeometryRevision, type GeometryRevisionHistory } from "./geometryRevisionHistory.ts";

import { STACKED_SHELF_LABEL, type StackedShelf } from "./stackedShelfBrief.ts";
export { parseStackedShelfBrief, STACKED_SHELF_SAMPLE, type StackedShelf } from "./stackedShelfBrief.ts";

export type StackedShelfHistory = GeometryRevisionHistory<StackedShelf>;
export type StackedShelfReview = Readonly<{ base: StackedShelfHistory; next: StackedShelfHistory; draft: StackedShelf }>;
export function previewStackedShelf(base: StackedShelfHistory, draft: StackedShelf): StackedShelfReview | null {
  const next = recordGeometryRevision(base, draft, (a, b) => a.levels.length === b.levels.length
    && a.levels.every((level, index) => level.width === b.levels[index].width));
  return next === base ? null : Object.freeze({ base, next, draft });
}

export function previewStackedShelfHistory(base: StackedShelfHistory, next: StackedShelfHistory): StackedShelfReview | null {
  return next.current ? Object.freeze({ base, next, draft: next.current }) : null;
}

export function applyStackedShelf(base: StackedShelfHistory, review: StackedShelfReview): StackedShelfHistory {
  return base === review.base ? review.next : base;
}

export function makeStackedShelf(draft: StackedShelf): Group {
  const group = new Group();
  group.name = STACKED_SHELF_LABEL;
  for (const level of draft.levels) {
    const mesh = new Mesh(new BoxGeometry(level.width / 1000, draft.thickness / 1000, draft.depth / 1000),
      new MeshStandardMaterial({ color: "#499cbd" }));
    mesh.name = level.label;
    mesh.userData.stackedShelfPartId = level.id;
    mesh.position.y = level.height / 1000;
    group.add(mesh);
  }
  return group;
}
