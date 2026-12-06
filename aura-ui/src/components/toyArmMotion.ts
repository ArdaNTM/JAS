import { MAX_TOY_ARM_ANGLE, type ToyArmId } from "./toyArmOperation.ts";
import { toyRobotRenderStyle, type ToyRobotSceneState } from "./toyRobotDesign.ts";

export function toyArmMotion(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId, end: number, seconds: number) {
  if ((id !== "toy.arm.left" && id !== "toy.arm.right") || !Number.isInteger(end) || end < 0 || end > MAX_TOY_ARM_ANGLE
      || !Number.isInteger(seconds) || seconds < 1 || seconds > 5) return null;
  const start = toyRobotRenderStyle(target, sceneState).arms[id];
  if (start === end) return null;
  return { start, end, seconds, sign: id === "toy.arm.left" ? -1 : 1, label: id === "toy.arm.left" ? "Sol kol" : "Sağ kol" };
}

export type ToyArmChannel = Readonly<{ end: number; delay: number }>;
export type ToyArmChannels = Readonly<Partial<Record<ToyArmId, ToyArmChannel>>>;

export function planToyArmClip(target: string, sceneState: ToyRobotSceneState | undefined, channels: ToyArmChannels, seconds: number) {
  const keys = Object.keys(channels);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 5 || !keys.length ||
      keys.some(key => key !== "toy.arm.left" && key !== "toy.arm.right")) return null;
  const ids = ["toy.arm.left", "toy.arm.right"] as const;
  const planned = [];
  for (const id of ids) {
    if (!Object.hasOwn(channels, id)) continue;
    const channel = channels[id];
    if (!channel || !Number.isInteger(channel.delay) || channel.delay < 0 || channel.delay >= seconds) return null;
    const motion = toyArmMotion(target, sceneState, id, channel.end, seconds);
    if (!motion) return null;
    planned.push({ ...motion, id, delay: channel.delay });
  }
  return planned.length ? planned : null;
}

export function previewToyArmAngle(motion: { start: number; end: number; delay: number; seconds: number }, at: number) {
  const t = Math.max(0, Math.min(1, (at - motion.delay) / (motion.seconds - motion.delay)));
  return motion.start + (motion.end - motion.start) * t;
}
