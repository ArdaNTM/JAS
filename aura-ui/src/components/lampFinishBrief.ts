import { normalizeDesignBrief } from "./designRevision.ts";
import { applyLampFinish, changeLamp, type LampFinish, type LampHistory } from "./lampDesign.ts";

export type LampFinishIntent = Readonly<{ kind: "new" | "edit"; finish: LampFinish }>;
export type LampFinishScope = Readonly<{ kind: "empty" } | { kind: "lamp"; history: LampHistory }>;
export type LampFinishPlan = Readonly<{ scope: LampFinishScope; intent: LampFinishIntent }>;

const finishOf = (word: string): LampFinish => word === "metalik" ? "metal" : "matte";

export function parseLampFinishBrief(raw: string): LampFinishIntent | null {
  if (raw.length > 120 || /[\r\n]/u.test(raw)) return null;
  const brief = normalizeDesignBrief(raw);
  const create = /^(?:renkten söz etmeden )?(?:bir )?(mat|metalik)(?: gölgeli| yüzeyli)? (?:bir )?masa lambası (?:tasarla|oluştur)$/u.exec(brief);
  if (create) return { kind: "new", finish: finishOf(create[1]) };
  const edit = /^(?:lambanın|masa lambasının) (?:dış )?yüzeyini (mat|metalik) yap$/u.exec(brief);
  return edit ? { kind: "edit", finish: finishOf(edit[1]) } : null;
}

export function previewLampFinish(scope: LampFinishScope | null, intent: LampFinishIntent): LampFinishPlan | null {
  if (!scope || (scope.kind === "empty") !== (intent.kind === "new")) return null;
  if (scope.kind === "lamp" && scope.history.current.finish === intent.finish) return null;
  return { scope, intent };
}

export function confirmLampFinish(scope: LampFinishScope | null, plan: LampFinishPlan): LampHistory | null {
  if (!scope || plan.scope !== scope || !previewLampFinish(scope, plan.intent)) return null;
  const baseline = scope.kind === "lamp" ? scope.history : changeLamp(null, { kind: "new", color: "beyaz" });
  if (!baseline) return null;
  const next = applyLampFinish(baseline, baseline.current, plan.intent.finish);
  return next === baseline ? null : next;
}
