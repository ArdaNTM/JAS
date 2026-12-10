import { astralSignals, type AstralSignalMode } from "./astralSignals.ts";
import type { AstralReviewPolicy, AstralReviewPreferences } from "./astralAppearanceReviewState.ts";

export const appearanceSignalGroups = [
  { id: "connection", label: "Bağlantı", modes: ["checking", "offline", "limited", "idle"] },
  { id: "input", label: "Ses girişi", modes: ["arming", "wake", "listening", "recognizing", "acoustic_stopped"] },
  { id: "output", label: "Yanıt ve onay", modes: ["processing", "responding", "speaking", "awaiting_approval", "error"] },
] as const satisfies readonly { id:string; label:string; modes:readonly AstralSignalMode[] }[];

export const appearanceSignalModes:readonly AstralSignalMode[] = appearanceSignalGroups.flatMap(group => [...group.modes]);

export function appearanceSignalNeighbor(mode:AstralSignalMode,delta:-1|1) {
  return appearanceSignalModes[appearanceSignalModes.indexOf(mode)+delta] ?? null;
}

export function appearanceReviewIdentity(active:AstralReviewPreferences,staged:AstralReviewPreferences,policy:AstralReviewPolicy) {
  return [active.appearance,active.shape,active.motion,staged.appearance,staged.shape,staged.motion,
    Number(policy.systemReduced),Number(policy.fixed),Number(policy.forcedColors)].join("/");
}

export type AppearanceSignalInspection = ReadonlyMap<string,ReadonlySet<AstralSignalMode>>;
const unmarked:ReadonlySet<AstralSignalMode>=new Set();

export function appearanceSignalMarks(inspection:AppearanceSignalInspection,identity:string) {
  return inspection.get(identity) ?? unmarked;
}

export function toggleAppearanceSignalMark(inspection:AppearanceSignalInspection,identity:string,mode:AstralSignalMode) {
  const change=new Map(inspection);
  const marks=new Set(appearanceSignalMarks(inspection,identity));
  if(!marks.delete(mode))marks.add(mode);
  if(marks.size)change.set(identity,marks);
  else change.delete(identity);
  return change;
}

export function appearanceSignalGroupSummary(marked:ReadonlySet<AstralSignalMode>) {
  return appearanceSignalGroups.map(group=>({
    label:group.label,
    total:group.modes.length,
    count:group.modes.reduce((count,mode)=>count+Number(marked.has(mode)),0),
    remaining:group.modes.filter(mode=>!marked.has(mode)).map(mode=>astralSignals[mode].label),
  }));
}
