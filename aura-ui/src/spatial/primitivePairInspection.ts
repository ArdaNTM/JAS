import { Box3, Mesh } from "three";
import { compareCreativePartBoxes, PART_BOX_TOLERANCE, type AssembledPartBox } from "../components/creativePartRelationship.ts";
import { makePrimitivePlan, primitivePartId, type PrimitivePlan } from "./localPrimitivePlan.ts";

const axes = ["X", "Y", "Z"] as const;

/** Measure the selected meshes in their assembled world frame. This is not a solid-surface test. */
export function inspectPrimitivePair(parts: PrimitivePlan, firstId: string, secondId: string) {
  const firstIndex = parts.findIndex((_, index) => primitivePartId(index) === firstId);
  const secondIndex = parts.findIndex((_, index) => primitivePartId(index) === secondId);
  if (firstIndex < 0 || secondIndex < 0 || firstIndex === secondIndex) return null;
  const scene = makePrimitivePlan(parts);
  try {
    scene.updateMatrixWorld(true);
    function millimetreBox(index: number): AssembledPartBox {
      const { min, max } = new Box3().setFromObject(scene.children[index], true);
      return { min: [min.x * 1000, min.y * 1000, min.z * 1000], max: [max.x * 1000, max.y * 1000, max.z * 1000] };
    }
    const a = millimetreBox(firstIndex), b = millimetreBox(secondIndex);
    const relation = compareCreativePartBoxes(new Map([[firstId, a], [secondId, b]]), firstId, secondId);
    if (!relation) return null;
    return {
      relation,
      axes: axes.map((axis, i) => {
        const overlap = Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
        if (overlap < -PART_BOX_TOLERANCE) return { axis, kind: "gap" as const, mm: -overlap };
        if (overlap > PART_BOX_TOLERANCE) return { axis, kind: "overlap" as const, mm: overlap };
        return { axis, kind: "near" as const, mm: 0 };
      }),
    };
  } finally {
    scene.traverse(node => {
      if (node instanceof Mesh) {
        node.geometry.dispose();
        for (const surface of Array.isArray(node.material) ? node.material : [node.material]) surface.dispose();
      }
    });
  }
}
