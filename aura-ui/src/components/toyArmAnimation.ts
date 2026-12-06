import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from "three";
import { makeCreativeScene } from "./creativeScenes.ts";
import type { ToyArmId } from "./toyArmOperation.ts";
import type { ToyRobotSceneState } from "./toyRobotDesign.ts";
import { planToyArmClip, type ToyArmChannels } from "./toyArmMotion.ts";

export function exportToyArmAnimation(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId, end: number, seconds: number) {
  return exportToyArmClip(target, sceneState, { [id]: { end, delay: 0 } }, seconds);
}

export async function exportToyArmClip(target: string, sceneState: ToyRobotSceneState | undefined, channels: ToyArmChannels, seconds: number) {
  const motions = planToyArmClip(target, sceneState, channels, seconds);
  if (!motions) throw new Error("Hareket açıları veya süreleri geçersiz.");
  const { exportCreativeGlb } = await import("./creativeGlb.ts");
  const scene = makeCreativeScene("toy-robot-v1", target, sceneState);
  const axis = new Vector3(0, 0, 1);
  const tracks = motions.map(motion => {
    const shoulder = scene.getObjectByName(motion.label);
    if (!shoulder || shoulder.userData.partId !== motion.id) throw new Error("Seçilen oyuncak omzu bulunamadı.");
    const start = shoulder.quaternion.toArray();
    const end = new Quaternion().setFromAxisAngle(axis, motion.sign * motion.end * Math.PI / 180).toArray();
    return new QuaternionKeyframeTrack(shoulder.uuid + ".quaternion",
      motion.delay ? [0, motion.delay, seconds] : [0, seconds],
      motion.delay ? [...start, ...start, ...end] : [...start, ...end]);
  });
  return exportCreativeGlb(scene, [new AnimationClip("Oyuncak omuz hareketi", seconds, tracks)]);
}
