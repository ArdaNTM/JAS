import type { VoiceSessionState } from "../voice/sessionState";
import type { AcousticStopReason } from "../voice/useFullDuplexAura";

import { astralSignals, type AstralSignalMode } from "./astralSignals.ts";

export type AstralCoreConnection = "checking" | "online" | "limited" | "offline";

/** Preserve the distinction between no reply, a reachable partial Core and a ready Core. */
export function astralCoreConnection(health: { status: string } | null | undefined): AstralCoreConnection {
  if (health === undefined) return "checking";
  const status = typeof health?.status === "string" ? health.status.trim().toLowerCase() : "";
  if (status === "degraded") return "limited";
  return ["ok", "healthy", "ready", "running"].includes(status) ? "online" : "offline";
}

export function astralPresence(state: VoiceSessionState, connection: AstralCoreConnection, waitingForWake: boolean, preparingCapture = false, recognizingVoice = false, acousticStopped = false) {
  // A local capture path may be open even when the Core is unreachable.
  // Never claim capture stopped; present Core connectivity independently.
  const mode: AstralSignalMode = state === "idle" && preparingCapture ? "arming"
    : state === "idle" && acousticStopped ? "acoustic_stopped"
    : state === "idle" && connection !== "online" ? connection
    : state === "listening" && recognizingVoice ? "recognizing"
    : state === "listening" && waitingForWake ? "wake" : state;
  return {
    mode,
    label: astralSignals[mode].label,
    detail: connection !== "online" && mode !== connection ? astralSignals[connection].label : undefined,
    staticOrbit: mode !== "listening" && mode !== "speaking" && mode !== "processing" && mode !== "responding",
    liveOrbit: mode === "listening" || mode === "speaking",
  };
}

const acousticStopLabels = {
  "audio-link": "Ses bağlantısı kesildi",
  "input-path": "Mikrofon akışı kesildi",
  "output-disabled": "Yanıt sesi kapatıldı",
} as const satisfies Record<AcousticStopReason, string>;

export type AstralAcousticStopNotice = Readonly<{ reason: AcousticStopReason; label: string }>;

export function astralAcousticStopNotice(reason: AcousticStopReason | null, hasCapture: boolean): AstralAcousticStopNotice | undefined {
  return reason && !hasCapture ? { reason, label: acousticStopLabels[reason] } : undefined;
}

const outputNotices = {
  muted: { mode: "muted", label: "Yanıt sesi kapalı" },
  unavailable: { mode: "unavailable", label: "Sesli yanıt bağlantısı kesildi" },
} as const;

export type AstralVoiceOutputNotice = typeof outputNotices[keyof typeof outputNotices];

/** Output availability is independent of a live microphone and Core health. */
export function astralVoiceOutputNotice({ active, enabled, eventConnected }: {
  active: boolean; enabled: boolean; eventConnected: boolean;
}): AstralVoiceOutputNotice | undefined {
  if (!active) return undefined;
  if (!enabled) return outputNotices.muted;
  return eventConnected ? undefined : outputNotices.unavailable;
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
