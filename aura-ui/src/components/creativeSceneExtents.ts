import { Box3, Vector3, type Object3D } from "three";

export type SceneExtents = Readonly<{ width: number; height: number; depth: number }>;

/** Capture the mesh-vertex extents of the assembled scene before view transforms.
 * Units are the model's own axis units, not calibrated physical dimensions. */
export function measureAssembledScene(model: Object3D, partIds: readonly string[]) {
  model.updateWorldMatrix(true, true);
  function measure(object: Object3D): SceneExtents | null {
    const bounds = new Box3().setFromObject(object, true);
    if (bounds.isEmpty()) return null;
    const { x, y, z } = bounds.getSize(new Vector3());
    if (![x, y, z].every(Number.isFinite)) return null;
    return { width: x, height: y, depth: z };
  }
  const whole = measure(model);
  const parts = new Map<string, SceneExtents>();
  for (const id of partIds) {
    const part = model.children.find(child => child.name === id);
    const extents = part && measure(part);
    if (extents) parts.set(id, extents);
  }
  return { whole, parts };
}
