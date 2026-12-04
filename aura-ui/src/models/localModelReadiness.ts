import { routeTasks, type RouteTask } from "./localRoutePreview.ts";

type RoleState = "unchecked" | "unconfigured" | "installed" | "missing";
export type LocalModelReadiness = { status: "checked" | "unavailable" | "disabled"; roles: Record<RouteTask, RoleState> };

export function parseLocalModelReadiness(value: unknown): LocalModelReadiness {
  const valid = value as Partial<LocalModelReadiness> | null;
  if (!valid || !["checked", "unavailable", "disabled"].includes(valid.status ?? "") || !valid.roles) throw new Error("Model durumu doğrulanamadı.");
  const states = valid.status === "checked" ? ["unconfigured", "installed", "missing"] : ["unchecked"];
  if (routeTasks.some(role => !states.includes(valid.roles?.[role] ?? ""))) throw new Error("Model durumu doğrulanamadı.");
  return {
    status: valid.status!,
    roles: { chat: valid.roles.chat, code: valid.roles.code, vision: valid.roles.vision },
  };
}
