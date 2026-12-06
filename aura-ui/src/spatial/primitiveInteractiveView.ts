import { Mesh, Vector3 } from "three";
import { makePrimitivePlan, primitivePartId, type PrimitivePlan } from "./localPrimitivePlan.ts";
import type { LocalGlbPart } from "./localGlbPreview.ts";

export type PrimitiveWireframe = LocalGlbPart & { id: string };

/** Read the applied scene's vertices directly without serializing an export or requesting any asset. */
export function appliedPrimitiveWireframes(parts: PrimitivePlan): PrimitiveWireframe[] {
  const scene = makePrimitivePlan(parts);
  scene.updateMatrixWorld(true);
  const position = new Vector3();
  try {
    return scene.children.map((mesh, slot) => {
      if (!(mesh instanceof Mesh)) throw new Error("Parça ağı okunamadı.");
      const vertices = mesh.geometry.getAttribute("position");
      const index = mesh.geometry.getIndex();
      const count = index?.count ?? vertices.count;
      if (count < 3 || count > 576 || count % 3 !== 0) throw new Error("Parça üçgenleri okunamadı.");
      const points: LocalGlbPart["points"] = [];
      for (let i = 0; i < count; i++) {
        position.fromBufferAttribute(vertices, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        points.push(position.toArray());
      }
      return { id: primitivePartId(slot), label: mesh.name, totalTriangles: count / 3, points };
    });
  } finally {
    scene.children.forEach(mesh => {
      if (!(mesh instanceof Mesh)) return;
      mesh.geometry.dispose();
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(material => material.dispose());
    });
  }
}
