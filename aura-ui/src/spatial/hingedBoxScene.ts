import { AnimationClip, BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Quaternion,
  QuaternionKeyframeTrack, Vector3 } from "three";
import { planHingeMotion, type HingeMotionPlan } from "./hingeMotionPlan.ts";

export const HINGE_PIVOT = Object.freeze([0, .14, 0] as const);
export const HINGE_LID_LENGTH = 1.04;
export const HINGE_PIVOT_LABEL = "Kapak menteşesi";
const Z_AXIS = new Vector3(0, 0, 1);

export function makeHingedBox() {
  const model = new Group();
  model.name = "Ahşap kapak maketi";
  const fixed = new Mesh(new BoxGeometry(1.16, .08, .68), new MeshStandardMaterial({ color: "#835632" }));
  fixed.name = "Sabit alt tabla";
  fixed.position.set(.56, .04, 0);
  const pivot = new Group();
  pivot.name = HINGE_PIVOT_LABEL;
  pivot.position.set(...HINGE_PIVOT);
  const lid = new Mesh(new BoxGeometry(HINGE_LID_LENGTH, .045, .64), new MeshStandardMaterial({ color: "#c19365" }));
  lid.name = "Hareketli kapak";
  lid.position.x = HINGE_LID_LENGTH / 2;
  pivot.add(lid);
  const shaft = new Mesh(new CylinderGeometry(.026, .026, .58, 12), new MeshStandardMaterial({ color: "#7f8e98" }));
  shaft.name = "Sabit dönme ekseni";
  shaft.rotation.x = Math.PI / 2;
  shaft.position.copy(pivot.position);
  model.add(fixed, shaft, pivot);
  return { model, pivot };
}

export async function exportHingedBoxMotion(plan: HingeMotionPlan) {
  const checked = planHingeMotion(plan.keyframes[1].degrees, plan.durationMs);
  if (!checked || checked.keyframes.some((frame, i) =>
    frame.ms !== plan.keyframes[i].ms || frame.degrees !== plan.keyframes[i].degrees)) {
    throw new Error("Hareket planı geçersiz.");
  }
  const { exportCreativeGlb } = await import("../components/creativeGlb.ts");
  const { model, pivot } = makeHingedBox();
  const times = checked.keyframes.map(frame => frame.ms / 1000);
  const rotations = checked.keyframes.flatMap(frame =>
    new Quaternion().setFromAxisAngle(Z_AXIS, frame.degrees * Math.PI / 180).toArray());
  const track = new QuaternionKeyframeTrack(pivot.uuid + ".quaternion", times, rotations);
  return exportCreativeGlb(model, [new AnimationClip("Kapağın açılıp kapanması", times[2], [track])]);
}
