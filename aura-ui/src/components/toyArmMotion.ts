import { MAX_TOY_ARM_ANGLE, type ToyArmId } from "./toyArmOperation.ts";
import { toyRobotRenderStyle, type ToyRobotSceneState } from "./toyRobotDesign.ts";

export function toyArmMotion(target: string, sceneState: ToyRobotSceneState | undefined, id: ToyArmId, end: number, seconds: number) {
  if ((id !== "toy.arm.left" && id !== "toy.arm.right") || !Number.isInteger(end) || end < 0 || end > MAX_TOY_ARM_ANGLE
      || !Number.isInteger(seconds) || seconds < 1 || seconds > 5) return null;
  const start = toyRobotRenderStyle(target, sceneState).arms[id];
  if (start === end) return null;
  return { start, end, seconds, sign: id === "toy.arm.left" ? -1 : 1, label: id === "toy.arm.left" ? "Sol kol" : "Sağ kol" };
}
