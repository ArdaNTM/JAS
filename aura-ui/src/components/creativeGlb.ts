import { ROOM_DESK_ID, ROOM_DESK_LABEL, ROOM_FURNITURE_LABEL, ROOM_LABEL } from "./officeDeskRevision.ts";
import { LAMP_BODY_SHAFT, LAMP_PARTS } from "./lampDesign.ts";
import { SHOULDER_FRAME_ID, SHOULDER_SOCKETS } from "./toyShoulderAssembly.ts";
import { BOOKSHELF_PARTS } from "../spatial/boxedBookshelf.ts";
import type { AnimationClip, BufferGeometry, Material, Mesh, Object3D, Texture } from "three";

export const GLB_MEDIA_TYPE = "model/gltf-binary";

// This function takes ownership of a fresh, assembled procedural scene.
export async function exportCreativeGlb(scene: Object3D, animations: AnimationClip[] = []): Promise<ArrayBuffer> {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  try {
    scene.traverse(object => {
      const partId = object.userData.partId;
      const primitivePartId = object.userData.primitivePartId;
      const primitiveName = /^Parça ([1-4]) · (?:mavi|sarı|yeşil|kırmızı) (?:kutu|silindir)$/u.exec(object.name);
      const bookshelfPartId = object.userData.bookshelfPartId;
      const shelfPart = (object as Mesh).isMesh && object.parent === scene && scene.name === "Kutulu kitap rafı"
        && BOOKSHELF_PARTS.some(part => part.id === bookshelfPartId && part.label === object.name);
      const stackedLevel = /^Kat ([1-5])$/u.exec(object.name);
      const stackedShelfPartId = object.userData.stackedShelfPartId;
      const stackedPart = (object as Mesh).isMesh && object.parent === scene
        && scene.name === "Katlı duvar rafı taslağı" && stackedLevel && stackedShelfPartId === "raf-kat-" + stackedLevel[1];
      const lampPart = scene.name === "Masa lambası konsepti" && object.parent === scene
        && !(object as Mesh).isMesh && LAMP_PARTS.some(part => part.id === object.userData.lampPartId && part.label === object.name);
      const lampShaft = scene.name === "Masa lambası konsepti" && (object as Mesh).isMesh
        && object.parent?.parent === scene && object.parent.name === LAMP_BODY_SHAFT.parent.label
        && !(object.parent as Mesh).isMesh && object.parent.userData.lampPartId === LAMP_BODY_SHAFT.parent.id
        && object.name === LAMP_BODY_SHAFT.label && object.userData.lampElementId === LAMP_BODY_SHAFT.id;
      const roomDesk = scene.name === ROOM_LABEL && object.parent?.parent === scene
        && object.parent.name === ROOM_FURNITURE_LABEL && object.name === ROOM_DESK_LABEL
        && !(object as Mesh).isMesh && object.userData.roomDeskId === ROOM_DESK_ID;
      const frame = scene.name === "Oyuncak robot konsepti" && object.parent === scene
        && object.name === "Gövde" && !(object as Mesh).isMesh && object.userData.shoulderFrameId === SHOULDER_FRAME_ID;
      const socket = scene.name === "Oyuncak robot konsepti" && object.parent?.parent === scene
        && object.parent.name === "Gövde" && object.parent.userData.shoulderFrameId === SHOULDER_FRAME_ID && !(object as Mesh).isMesh
        && SHOULDER_SOCKETS.find(definition => definition.id === object.userData.shoulderSocketId
          && definition.label === object.name && object.children.some(child => child.userData.partId === definition.armId));
      // Preserve bounded authored semantic IDs only, never arbitrary metadata.
      object.userData = (partId === "toy.arm.left" && object.name === "Sol kol")
        || (partId === "toy.arm.right" && object.name === "Sağ kol") ? { partId }
        : (object as Mesh).isMesh && primitiveName && primitivePartId === "parca-" + primitiveName[1]
          ? { primitivePartId } : shelfPart ? { bookshelfPartId } : stackedPart ? { stackedShelfPartId } : lampPart ? { lampPartId: object.userData.lampPartId } : lampShaft ? { lampElementId: LAMP_BODY_SHAFT.id } : roomDesk ? { roomDeskId: ROOM_DESK_ID } : socket ? { shoulderSocketId: socket.id } : frame ? { shoulderFrameId: SHOULDER_FRAME_ID } : {};
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      for (const surface of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        materials.add(surface);
        const map = (surface as Material & { map?: Texture | null }).map;
        if (map?.isTexture) textures.add(map);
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
    textures.forEach(texture => texture.dispose());
  }
}
