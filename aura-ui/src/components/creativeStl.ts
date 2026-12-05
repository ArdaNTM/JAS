import type { BufferGeometry, Material, Mesh, Object3D } from "three";

const LIMIT = 80_000;
export const STL_MEDIA_TYPE = "model/stl";

/** Takes ownership of freshly generated scene parts. Model units are not physical units. */
export async function exportCreativeStl(scene: Object3D): Promise<ArrayBuffer> {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  let triangles = 0;
  let invalid = false;
  try {
    scene.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
      const positions = mesh.geometry.getAttribute("position");
      const count = mesh.geometry.index?.count ?? positions?.count ?? 0;
      if (!positions || positions.itemSize !== 3 || count < 3 || count % 3 !== 0) invalid = true;
      else triangles += count / 3;
    });
    if (invalid || triangles < 1 || triangles > LIMIT) throw new Error("STL geometry outside the export bounds");
    scene.updateWorldMatrix(true, true);
    const { STLExporter } = await import("three/addons/exporters/STLExporter.js");
    const result = new STLExporter().parse(scene, { binary: true });
    if (result.byteLength !== 84 + 50 * triangles || result.getUint32(80, true) !== triangles) {
      throw new Error("Invalid binary STL output");
    }
    for (let offset = 84; offset < result.byteLength; offset += 50) {
      for (let item = 0; item < 12; item++) {
        if (!Number.isFinite(result.getFloat32(offset + item * 4, true))) throw new Error("Invalid STL coordinate");
      }
    }
    return result.buffer;
  } finally {
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => material.dispose());
  }
}
