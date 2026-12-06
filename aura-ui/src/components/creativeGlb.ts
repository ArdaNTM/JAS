import { BOOKSHELF_PARTS } from "../spatial/boxedBookshelf.ts";
import type { AnimationClip, BufferGeometry, Material, Mesh, Object3D } from "three";

export const GLB_MEDIA_TYPE = "model/gltf-binary";

// This function takes ownership of a fresh, assembled procedural scene.
export async function exportCreativeGlb(scene: Object3D, animations: AnimationClip[] = []): Promise<ArrayBuffer> {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  try {
    scene.traverse(object => {
      const partId = object.userData.partId;
      const primitivePartId = object.userData.primitivePartId;
      const primitiveName = /^Parça ([1-4]) · (?:mavi|sarı|yeşil|kırmızı) (?:kutu|silindir)$/u.exec(object.name);
      const bookshelfPartId = object.userData.bookshelfPartId;
      const shelfPart = (object as Mesh).isMesh && object.parent === scene && scene.name === "Kutulu kitap rafı"
        && BOOKSHELF_PARTS.some(part => part.id === bookshelfPartId && part.label === object.name);
      // Preserve bounded authored semantic IDs only, never arbitrary metadata.
      object.userData = (partId === "toy.arm.left" && object.name === "Sol kol")
        || (partId === "toy.arm.right" && object.name === "Sağ kol") ? { partId }
        : (object as Mesh).isMesh && primitiveName && primitivePartId === "parca-" + primitiveName[1]
          ? { primitivePartId } : shelfPart ? { bookshelfPartId } : {};
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      for (const surface of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        materials.add(surface);
      }
    });
    const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
    const result = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, animations });
    if (!(result instanceof ArrayBuffer) || result.byteLength < 20) {
      throw new Error("GLB export returned no binary model");
    }
    return result;
  } finally {
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => material.dispose());
  }
}
