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


export function ContinuousRecognitionSkip({ voice, className }: {
  voice: Pick<State, "active"> & { skipPiece: Readonly<{ skip: () => void }> | null };
  className?: string;
}) {
  if (!voice.active || !voice.skipPiece) return null;
  return <button type="button" className={className} onClick={voice.skipPiece.skip}
    title="Bu tanıma isteğini iptal eder; mikrofon dinlemeyi sürdürür.">Bu ses parçasını atla</button>;
}
