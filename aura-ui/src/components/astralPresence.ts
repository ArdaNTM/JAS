import type { VoiceSessionState } from "../voice/sessionState";

import { astralSignals, type AstralSignalMode } from "./astralSignals.ts";

export type AstralCoreConnection = "checking" | "online" | "limited" | "offline";

/** Preserve the distinction between no reply, a reachable partial Core and a ready Core. */
export function astralCoreConnection(health: { status: string } | null | undefined): AstralCoreConnection {
  if (health === undefined) return "checking";
  const status = typeof health?.status === "string" ? health.status.trim().toLowerCase() : "";
  if (status === "degraded") return "limited";
  return ["ok", "healthy", "ready", "running"].includes(status) ? "online" : "offline";
}

export function astralPresence(state: VoiceSessionState, connection: AstralCoreConnection, waitingForWake: boolean, preparingCapture = false) {
  // A local capture path may be open even when the Core is unreachable.
  // Never claim capture stopped; present Core connectivity independently.
  const mode: AstralSignalMode = state === "idle" && preparingCapture ? "arming"
    : state === "idle" && connection !== "online" ? connection
    : state === "listening" && waitingForWake ? "wake" : state;
  return {
    mode,
    label: astralSignals[mode].label,
    detail: connection !== "online" && mode !== connection ? astralSignals[connection].label : undefined,
    staticOrbit: mode !== "listening" && mode !== "speaking" && mode !== "processing" && mode !== "responding",
    liveOrbit: mode === "listening" || mode === "speaking",
  };
}

/** Local replay is an output-only presentation, not a new conversation state.
 * It must never mask pending approval, work, capture or a real error. */
export function crestSessionWithReplay(state:VoiceSessionState, replayAccepted:boolean):VoiceSessionState {
  return replayAccepted && state==="idle" ? "speaking" : state;
}

/** One live-region owner for an identical session notice; never suppress other activity. */
export function crestOwnsActivityNotice(hasCrest: boolean, activityLabel: string, presenceLabel: string) {
  return hasCrest && activityLabel === presenceLabel;
}
