import type { useAuraVoice } from "../voice/useAuraVoice";

type Recorder = Pick<ReturnType<typeof useAuraVoice>, "available" | "state" | "start" | "stop" | "cancelStarting">;

export default function OneWayRecordControl({ voice, blocked, idleLabel, stopLabel, className }: {
  voice: Recorder; blocked: boolean; idleLabel: string; stopLabel: string; className?: string;
}) {
  const preparing = voice.state === "starting";
  const recording = voice.state === "recording";
  return <button type="button" className={className}
    disabled={!preparing && !recording && (blocked || !voice.available || voice.state === "transcribing")}
    onClick={preparing ? voice.cancelStarting : recording ? voice.stop : voice.start}>
    {preparing ? "Mikrofon açılışını iptal et" : recording ? stopLabel : idleLabel}
  </button>;
}
