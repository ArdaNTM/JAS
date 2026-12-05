import { Box3, Vector3, type Object3D } from "three";

import { isValidPartBox, type AssembledPartBox } from "./creativePartRelationship.ts";

export type SceneExtents = Readonly<{ width: number; height: number; depth: number }>;

/** Capture the mesh-vertex extents of the assembled scene before view transforms.
 * Units are the model's own axis units, not calibrated physical dimensions. */
export function measureAssembledScene(model: Object3D, partIds: readonly string[]) {
  model.updateWorldMatrix(true, true);
  function measure(object: Object3D): { extents: SceneExtents; box: AssembledPartBox } | null {
    const bounds = new Box3().setFromObject(object, true);
    if (bounds.isEmpty()) return null;
    const { x, y, z } = bounds.getSize(new Vector3());
    if (![x, y, z].every(Number.isFinite)) return null;
    const box: AssembledPartBox = { min: [bounds.min.x, bounds.min.y, bounds.min.z], max: [bounds.max.x, bounds.max.y, bounds.max.z] };
    return { extents: { width: x, height: y, depth: z }, box };
  }
  const whole = measure(model)?.extents ?? null;
  const parts = new Map<string, SceneExtents>();
  const partBoxes = new Map<string, AssembledPartBox>();
  for (const id of partIds) {
    const matching = model.children.filter(child => child.name === id);
    if (matching.length !== 1) continue;
    const measured = measure(matching[0]);
    if (!measured) continue;
    parts.set(id, measured.extents);
    if (isValidPartBox(measured.box)) partBoxes.set(id, measured.box);
  }
  return { whole, parts, partBoxes };
}
