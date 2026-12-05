import { makeCreativeScene, type CreativeModelId } from "./creativeScenes.ts";
import { measureAssembledScene } from "./creativeSceneExtents.ts";
import type { Material, Mesh } from "three";

export type CreativeExportFormat = "glb" | "stl";
const glbNames: Record<CreativeModelId, string> = {
  "house-v1": "aura-ev.glb",
  "character-v1": "aura-karakter.glb",
  "toy-robot-v1": "aura-oyuncak-robot.glb",
  "room-v1": "aura-ic-mekan.glb",
  "lamp-v1": "aura-masa-lambasi.glb",
  "relief-v1": "aura-dekoratif-rolyef.glb",
};

export async function prepareCreativeExport(creative: CreativeModelId, target: string, format: CreativeExportFormat) {
  if (format !== "glb" && (format !== "stl" || creative !== "lamp-v1")) throw new Error("Unsupported creative export");
  const writer = format === "stl"
    ? await import("./creativeStl.ts").then(module => ({ encode: module.exportCreativeStl, mime: module.STL_MEDIA_TYPE }))
    : await import("./creativeGlb.ts").then(module => ({ encode: module.exportCreativeGlb, mime: module.GLB_MEDIA_TYPE }));
  const model = makeCreativeScene(creative, target);
  const { whole } = measureAssembledScene(model, []);
  if (!whole) {
    const materials = new Set<Material>();
    model.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
    });
    for (const material of materials) material.dispose();
    throw new Error("Missing assembled model extents");
  }
  const bytes = await writer.encode(model);
  return { bytes, extents: whole, mime: writer.mime,
    name: format === "stl" ? "aura-masa-lambasi-model-birimi.stl" : glbNames[creative] };
}
