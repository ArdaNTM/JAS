import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from "three";
import { makeCreativeScene } from "./creativeScenes.ts";
import type { ToyArmId } from "./toyArmOperation.ts";
import type { ToyRobotSceneState } from "./toyRobotDesign.ts";
import { toyArmMotion } from "./toyArmMotion.ts";

export async function exportToyArmAnimation(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId, end: number, seconds: number) {
  const motion = toyArmMotion(target, sceneState, id, end, seconds);
  if (!motion) throw new Error("Hareket açıları veya süresi geçersiz.");
  const { exportCreativeGlb } = await import("./creativeGlb.ts");
  const scene = makeCreativeScene("toy-robot-v1", target, sceneState);
  const shoulder = scene.getObjectByName(motion.label)!;
  const axis = new Vector3(0, 0, 1);
  const endRotation = new Quaternion().setFromAxisAngle(axis, motion.sign * end * Math.PI / 180);
  const track = new QuaternionKeyframeTrack(shoulder.uuid + ".quaternion", [0, seconds],
    [...shoulder.quaternion.toArray(), ...endRotation.toArray()]);
  return exportCreativeGlb(scene, [new AnimationClip(motion.label + " hareketi", seconds, [track])]);
}
