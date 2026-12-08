import type { VoiceSessionState } from "../voice/sessionState";

const labels: Record<VoiceSessionState, string> = {
  idle: "Hazır", listening: "Dinliyor", speaking: "Konuşuyor", processing: "İşliyor",
  responding: "Yanıt hazırlıyor", awaiting_approval: "Onay bekliyor", error: "Hata",
};

export function astralPresence(state: VoiceSessionState, coreOnline: boolean, waitingForWake: boolean) {
  // A local capture path may be open even when the Core is unreachable.
  // Never claim capture stopped; present Core connectivity independently.
  const mode = state === "idle" && !coreOnline ? "offline"
    : state === "listening" && waitingForWake ? "wake" : state;
  return {
    mode,
    label: mode === "offline" ? "Çekirdek çevrimdışı"
      : mode === "wake" ? "“Hey AURA” bekleniyor" : labels[mode],
    detail: !coreOnline && mode !== "offline" ? "Çekirdek çevrimdışı" : undefined,
    staticOrbit: mode !== "listening" && mode !== "speaking" && mode !== "processing" && mode !== "responding",
    liveOrbit: mode === "listening" || mode === "speaking",
  };
}
