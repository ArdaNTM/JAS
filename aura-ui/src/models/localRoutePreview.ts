export const routeTasks = ["chat", "code", "vision"] as const;
export type RouteTask = typeof routeTasks[number];
type Role = RouteTask | "general";
export type LocalRouteCandidate = {
  id: string; role: Role; ready: boolean; capabilities: readonly RouteTask[]; scope: "local" | "cloud";
};
export const routeExamples = [
  {id:"local-chat",role:"chat",ready:true,capabilities:["chat"],scope:"local"},
  {id:"local-code",role:"code",ready:true,capabilities:["chat","code"],scope:"local"},
  {id:"local-vision",role:"vision",ready:true,capabilities:["chat","vision"],scope:"local"},
  {id:"local-general",role:"general",ready:true,capabilities:["chat","code"],scope:"local"},
] as const satisfies readonly LocalRouteCandidate[];

export function previewLocalRoute(inventory: readonly LocalRouteCandidate[], task: RouteTask) {
  if (!routeTasks.includes(task) || inventory.length > 12) throw new Error("Model önizleme sınırı aşıldı.");
  const ids = new Set<string>();
  for (const candidate of inventory) {
    if (!/^[a-z0-9-]{1,48}$/.test(candidate.id) || ids.has(candidate.id)) throw new Error("Örnek model kimliği geçersiz.");
    ids.add(candidate.id);
  }
  const rejected = inventory.flatMap(item => {
    const reason = item.scope !== "local" ? "not-local" : item.ready !== true ? "not-ready"
      : !item.capabilities.includes(task) ? "unsupported"
      : item.role !== task && item.role !== "general" ? "not-preferred" : null;
    return reason ? [{ id: item.id, reason }] : [];
  });
  const denied = new Set(rejected.map(item => item.id));
  const eligible = inventory.filter(item => !denied.has(item.id)).sort((a,b) =>
    Number(b.role === task) - Number(a.role === task) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const model = eligible[0];
  return { selected: model?.id ?? null,
    reason: model ? model.role === task ? "specialized" : "local-fallback" : "no-local-match",
    rejected } as const;
}
