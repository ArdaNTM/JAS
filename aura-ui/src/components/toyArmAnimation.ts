import { AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack } from "three";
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
  const tracks = motions.map(motion => {
    const shoulder = scene.getObjectByName(motion.label);
    if (!shoulder || shoulder.userData.partId !== motion.id) throw new Error("Seçilen oyuncak omzu bulunamadı.");
    const times = motion.keyframes.map(frame => frame.at);
    const rotations = motion.keyframes.flatMap((frame, index) => index === 0 ? shoulder.quaternion.toArray()
      : new Quaternion().setFromEuler(new Euler(shoulder.rotation.x, 0,
        motion.sign * frame.angle * Math.PI / 180, "XYZ")).toArray());
    return new QuaternionKeyframeTrack(shoulder.uuid + ".quaternion", times, rotations);
  });
  return exportCreativeGlb(scene, [new AnimationClip("Oyuncak omuz hareketi", seconds, tracks)]);
}
