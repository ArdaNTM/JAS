import type { VoiceSessionState } from "../voice/sessionState";

import { astralSignals, type AstralSignalMode } from "./astralSignals.ts";

export function astralPresence(state: VoiceSessionState, coreOnline: boolean, waitingForWake: boolean) {
  // A local capture path may be open even when the Core is unreachable.
  // Never claim capture stopped; present Core connectivity independently.
  const mode: AstralSignalMode = state === "idle" && !coreOnline ? "offline"
    : state === "listening" && waitingForWake ? "wake" : state;
  return {
    mode,
    label: astralSignals[mode].label,
    detail: !coreOnline && mode !== "offline" ? astralSignals.offline.label : undefined,
    staticOrbit: mode !== "listening" && mode !== "speaking" && mode !== "processing" && mode !== "responding",
    liveOrbit: mode === "listening" || mode === "speaking",
  };
}

/** One live-region owner for an identical session notice; never suppress other activity. */
export function crestOwnsActivityNotice(hasCrest: boolean, activityLabel: string, presenceLabel: string) {
  return hasCrest && activityLabel === presenceLabel;
}
