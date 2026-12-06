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
  // Keep the socket's world transform while omitting its assembly-only node.
  // Hidden siblings remain in the owned scene so the exporter still disposes them.
  scene.attach(arm);
  for (const sibling of scene.children) if (sibling !== arm) sibling.visible = false;
  return exportCreativeGlb(scene);
}
