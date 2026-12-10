import { astralAppearanceName, type AstralAppearanceId } from "./astralAppearance.ts";
import { crestShapeLabel, type CrestShape } from "./astralCrestDesign.ts";
import { astralDisplayedMotion, astralMotionName, type AstralMotionId } from "./astralMotion.ts";

export type AstralReviewPreferences = Readonly<{
  appearance: AstralAppearanceId;
  shape: CrestShape;
  motion: AstralMotionId;
}>;
export type AstralReviewPolicy = Readonly<{
  systemReduced:boolean;
  fixed:boolean;
  forcedColors:boolean;
}>;

export const astralReviewLayouts = [
  { id:"pair", label:"Yan yana / peş peşe" },
  { id:"current", label:"Kullanılanı büyüt" },
  { id:"staged", label:"Taslağı büyüt" },
] as const;
export type AstralReviewLayout = typeof astralReviewLayouts[number]["id"];

export function astralAppearanceReview(applied:AstralReviewPreferences,draft:AstralReviewPreferences,policy:AstralReviewPolicy) {
  const format=(settings:AstralReviewPreferences)=>({
    material:astralAppearanceName(settings.appearance),
    shape:crestShapeLabel(settings.shape),
    requested:astralMotionName(settings.motion),
    effective:astralDisplayedMotion(settings.motion,policy),
  });
  const active=format(applied), staged=format(draft);
  // A policy override is not a user edit. Do not lose a real staged motion
  // choice merely because both specimens look still in the current system.
  const changes=[
    { id:"surface", label:"Yüzey", before:active.material, after:staged.material, changed:applied.appearance!==draft.appearance },
    { id:"shape", label:"Biçim", before:active.shape, after:staged.shape, changed:applied.shape!==draft.shape },
    { id:"motion", label:"Hareket seçimi", before:active.requested, after:staged.requested, changed:applied.motion!==draft.motion },
  ] as const;
  return { active, staged, changes, changeCount:changes.filter(change=>change.changed).length };
}
