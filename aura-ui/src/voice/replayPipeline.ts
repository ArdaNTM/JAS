type Synthesized<Audio> = { ok: true; audio: Audio } | { ok: false; error: unknown } | null;

/** A single look-ahead: start the next local synthesis only after scheduling
 * the current buffer, never synthesize overlapping requests or reorder audio. */
export async function playLocalReplay<Audio>(
  chunks: readonly string[],
  synthesize: (text: string) => Promise<Audio>,
  play: (audio: Audio, onScheduled: () => void) => Promise<void>,
  active: () => boolean,
  onCompleted?: (count: number) => void | false,
): Promise<void> {
  const request = (text: string): Promise<Synthesized<Audio>> =>
    Promise.resolve().then(async () => {
      if (!active()) return null;
      try { return { ok: true, audio: await synthesize(text) }; }
      catch (error) { return { ok: false, error }; }
    });

  if (!chunks.length || !active()) return;
  let pending = request(chunks[0]);
  for (let index = 0; index < chunks.length; index++) {
    const result = await pending;
    if (!result || !active()) return;
    if (result.ok === false) throw result.error;
    let lookAhead: Promise<Synthesized<Audio>> | undefined;
    const next = chunks[index + 1];
    const prepareNext = () => {
      if (next !== undefined && active()) return lookAhead ??= request(next);
    };
    await play(result.audio, prepareNext);
    if (!active()) return;
    if (onCompleted?.(index + 1) === false) return;
    // A player that resolves without reporting a scheduled start can still
    // proceed safely in sequence. Production reports start once per buffer.
    const following = prepareNext();
    if (following) pending = following;
  }
}
