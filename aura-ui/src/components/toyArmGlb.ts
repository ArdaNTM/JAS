import { exportCreativeGlb } from "./creativeGlb.ts";
import { makeCreativeScene } from "./creativeScenes.ts";
import type { ToyArmId } from "./toyArmOperation.ts";
import type { ToyRobotSceneState } from "./toyRobotDesign.ts";

export const TOY_ARM_EXPORTS = {
  "toy.arm.left": { label: "Sol kol", filename: "aura-temsili-robot-sol-kol.glb" },
  "toy.arm.right": { label: "Sağ kol", filename: "aura-temsili-robot-sag-kol.glb" },
} as const;

/** Keep the authored assembly transforms but export only one arm's meshes. */
export async function exportToyArmGlb(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId) {
  if (!Object.hasOwn(TOY_ARM_EXPORTS, id)) throw new Error("Seçilen oyuncak kolu bulunamadı.");
  const scene = makeCreativeScene("toy-robot-v1", target, sceneState);
  const arm = scene.getObjectByProperty("name", TOY_ARM_EXPORTS[id].label)!;
  // GLTFExporter skips invisible branches. The standard export still owns and
  // disposes every geometry and material, including the hidden siblings.
  for (let node = arm; node.parent; node = node.parent) {
    for (const sibling of node.parent.children) if (sibling !== node) sibling.visible = false;
  }
  return exportCreativeGlb(scene);
}
