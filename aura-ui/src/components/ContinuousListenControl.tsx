type State = Readonly<{
  active: boolean;
  starting: boolean;
  start: () => Promise<void>;
  stop: () => void;
}>;

export default function ContinuousListenControl({ voice, idleLabel, blocked, className }: {
  voice: State;
  idleLabel: string;
  blocked: boolean;
  className?: string;
}) {
  const ownsCapture = voice.starting || voice.active;
  return <button type="button" className={className} aria-pressed={voice.active}
    disabled={blocked && !ownsCapture} onClick={() => {
      if (ownsCapture) voice.stop();
      else if (!blocked) void voice.start();
    }}>
    {voice.starting ? "Dinleme hazırlığını iptal et" : voice.active ? "Dinlemeyi kapat" : idleLabel}
  </button>;
}
