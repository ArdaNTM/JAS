import { getCylinderPose } from "./engineCycle.ts";

const banks = [0, 1] as const;
const cylinders = [0, 1, 2] as const;
type MotorPoses = ReadonlyArray<ReadonlyArray<ReturnType<typeof getCylinderPose>>>;

/** Scoped to one renderer. Paused geometry uses the previous exact pose, never an approximation. */
export function createMotorScenePoseCache(read = getCylinderPose) {
  let previousAngle: number | undefined;
  let previousPoses: MotorPoses | undefined;
  return (angle: number): MotorPoses => {
    if (previousPoses && angle === previousAngle) return previousPoses;
    previousPoses = banks.map(bank => cylinders.map(cylinder => read(angle, bank, cylinder)));
    previousAngle = angle;
    return previousPoses;
  };
}
