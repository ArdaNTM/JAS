import type { VoiceSessionState } from "../voice/sessionState";
import { astralSignals, type AstralSignalMode } from "../components/astralSignals.ts";

const presentation = {
  standby: "Beklemede",
  listening: "Dinliyor",
  wake: astralSignals.wake.label,
  recognizing: astralSignals.recognizing.label,
  answering: "Yanıt hazırlanıyor",
  speaking: "Konuşuyor",
  planning: "Görev planlanıyor",
  discovery: "GitHub keşfi",
  task: "Görev durumu izleniyor",
  review: "Owner onayı bekleniyor",
  engineering: "3B çalışma alanı açık",
  error: "İşlem hatası",
} as const;

export function astralActivity(input: {
  session: VoiceSessionState;
  waitingForWake?: boolean;
  recognizingVoice?: boolean;
  task: "idle" | "thinking" | "executing";
  discoveryRunning: boolean;
  sceneVisible: boolean;
  operationError: boolean;
}) {
  const { session, task, discoveryRunning, sceneVisible, operationError, waitingForWake, recognizingVoice } = input;
  const mode: keyof typeof presentation = session === "awaiting_approval" ? "review"
    : session === "error" || operationError ? "error"
    : session === "speaking" ? "speaking"
    : task === "executing" && discoveryRunning ? "discovery"
    : task === "thinking" ? "planning"
    : task === "executing" ? "task"
    : session === "processing" || session === "responding" ? "answering"
    : session === "listening" ? recognizingVoice ? "recognizing" : waitingForWake ? "wake" : "listening"
    : sceneVisible ? "engineering"
    : "standby";
  return { mode, label: presentation[mode] };
}

/** Match the activity to the real central phase, rather than matching prose.
 * Preparing a reply already has a crest label even when the words differ. */
export function astralCrestCoversVoiceActivity(activity: keyof typeof presentation, phase: AstralSignalMode) {
  switch (activity) {
    case "wake": return phase === "wake";
    case "listening": return phase === "listening";
    case "recognizing": return phase === "recognizing";
    case "answering": return phase === "processing" || phase === "responding";
    case "speaking": return phase === "speaking";
    default: return false;
  }
}
