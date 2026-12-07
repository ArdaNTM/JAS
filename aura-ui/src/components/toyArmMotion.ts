import { MAX_TOY_ARM_ANGLE, type ToyArmId } from "./toyArmOperation.ts";
import { toyRobotRenderStyle, type ToyRobotSceneState } from "./toyRobotDesign.ts";

const validAngle = (angle: number) => Number.isInteger(angle) && angle >= 0 && angle <= MAX_TOY_ARM_ANGLE;

function makeMotion(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId, end: number, seconds: number,
  interior?: number) {
  if ((id !== "toy.arm.left" && id !== "toy.arm.right") || !validAngle(end)
      || !Number.isInteger(seconds) || seconds < 1 || seconds > 5) return null;
  const start = toyRobotRenderStyle(target, sceneState).arms[id];
  if (start === end && (interior === undefined || interior === start)) return null;
  return { start, end, seconds, sign: id === "toy.arm.left" ? -1 : 1, label: id === "toy.arm.left" ? "Sol kol" : "Sağ kol" };
}

export function toyArmMotion(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId, end: number, seconds: number) {
  return makeMotion(target, sceneState, id, end, seconds);
}

export type ToyArmKeyframe = Readonly<{ at: number; angle: number }>;
export type ToyArmChannel = Readonly<{ end: number; delay: number; interior?: ToyArmKeyframe }>;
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
    const interior = channel.interior;
    if (interior !== undefined && (!interior || !Number.isInteger(interior.at * 10) ||
      interior.at <= channel.delay || interior.at >= seconds || !validAngle(interior.angle))) return null;
    const motion = makeMotion(target, sceneState, id, channel.end, seconds, interior?.angle);
    if (!motion) return null;
    const keyframes: ToyArmKeyframe[] = [{ at: 0, angle: motion.start }];
    if (channel.delay) keyframes.push({ at: channel.delay, angle: motion.start });
    if (interior) keyframes.push({ at: interior.at, angle: interior.angle });
    keyframes.push({ at: seconds, angle: motion.end });
    planned.push({ ...motion, id, delay: channel.delay, keyframes });
  }
  return planned.length ? planned : null;
}

export function previewToyArmAngle(motion: { keyframes: readonly ToyArmKeyframe[] }, at: number) {
  const frames = motion.keyframes;
  const time = Number.isFinite(at) ? at : 0;
  if (time <= frames[0].at) return frames[0].angle;
  for (let i = 1; i < frames.length; i++) {
    const next = frames[i], prior = frames[i - 1];
    if (time <= next.at) return prior.angle + (next.angle - prior.angle) * (time - prior.at) / (next.at - prior.at);
  }
  return frames.at(-1)!.angle;
}
