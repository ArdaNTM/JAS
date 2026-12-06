import { useCallback, useEffect, useRef, useState } from "react";
import { speechReplayPlan, type ReplaySectionScope } from "./speechReplaySegments";
import { synthesizeLocalSpeech } from "../api/client";
import { BrowserAudioInterrupted, OrderedAudioPlayback } from "./orderedAudioPlayback";
import { prepareReplayAudio, ReplayAudioBufferDeadline, ReplayAudioPreparationDeadline } from "./replayAudioPreparation";
import { playLocalReplay } from "./replayPipeline";
import { boundedReplaySynthesis, ReplaySynthesisDeadline } from "./replaySynthesisDeadline";

type ReplayState = "idle" | "preparing" | "playing" | "error";
type ReplaySession = { abort: AbortController; player: OrderedAudioPlayback; reply: object };
type ReplayPosition = { reply: object; chunks: readonly string[]; bounded: boolean; start: number; next: number };

/** Replay only a deliberately selected response, without model inference or microphone capture. */
export function useSpeechReplay(allowed: boolean, reply: object | undefined) {
  const [state, setState] = useState<ReplayState>("idle");
  const [message, setMessage] = useState("");
  const ref = useRef<ReplaySession | null>(null);
  const failed = useRef<ReplayPosition | null>(null);
  const [failedPosition, setFailedPosition] = useState<ReplayPosition | null>(null);
  const clearFailure = useCallback(() => { failed.current = null; setFailedPosition(null); }, []);

  const release = useCallback(() => {
    const session = ref.current;
    ref.current = null;
    if (!session) return;
    session.abort.abort();
    void session.player.close().catch(() => undefined);
  }, []);

  const stop = useCallback(() => {
    if (!ref.current && !failed.current) return;
    clearFailure();
    release();
    setState("idle");
    setMessage("Seslendirme durduruldu.");
  }, [release, clearFailure]);

  useEffect(() => {
    if (!allowed || (ref.current && ref.current.reply !== reply) || (failed.current && failed.current.reply !== reply)) stop();
  }, [allowed, reply, stop]);
  useEffect(() => {
    window.addEventListener("aura:voice-mute", stop);
    window.addEventListener("aura:voice-barge-in", stop);
    return () => {
      window.removeEventListener("aura:voice-mute", stop);
      window.removeEventListener("aura:voice-barge-in", stop);
      release();
    };
  }, [stop, release]);

  function play(raw: string, rate: number, segment?: number, scope?: ReplaySectionScope) {
    if (!allowed || !reply || ref.current) return;
    const plan = speechReplayPlan(raw, segment, scope);
    if (!plan) return;
    const { chunks, bounded } = plan;
    if (!chunks.length) {
      clearFailure();
      setState("error");
      setMessage("Bu yanıtta seslendirilecek metin bulunmuyor.");
      return;
    }
    run({ reply, chunks, bounded, start: segment ?? 0, next: 0 }, rate);
  }

  function run(position: ReplayPosition, rate: number) {
    if (!allowed || ref.current || position.reply !== reply) return;
    clearFailure();
    const { bounded, start } = position;
    const chunks = position.chunks.slice(position.next);
    let next = position.next;
    const session: ReplaySession = { abort: new AbortController(), player: new OrderedAudioPlayback(), reply: position.reply };
    ref.current = session;
    const current = () => ref.current === session && !session.abort.signal.aborted;
    setState("preparing");
    const limitMessage = bounded ? " İlk 6000 karakterle sınırlı." : "";
    setMessage(`Bölüm ${start + next + 1} hazırlanıyor.${limitMessage}`);
    // Do this synchronously in the button gesture, before network/decoding awaits.
    const ready = prepareReplayAudio(() => session.player.prepare(), session.abort.signal);
    void (async () => {
      try {
        await ready;
        await playLocalReplay(chunks, chunk => boundedReplaySynthesis(signal => synthesizeLocalSpeech(chunk, signal),
          session.abort.signal), (audio, scheduled) => {
          const bytes = Uint8Array.from(atob(audio.audio_base64), character => character.charCodeAt(0));
          return session.player.enqueue(new Blob([bytes], { type: audio.mime_type }), () => {
            if (!current()) return;
            scheduled();
            setState("playing");
            setMessage(`Bölüm ${start + next + 1} seslendiriliyor.${limitMessage}`);
          }, rate, { failOnInterruption: true, replayPreparation: { signal: session.abort.signal } });
        }, current, count => {
          next = position.next + count;
          if (next < position.chunks.length) {
            setState("preparing");
            setMessage(`Bölüm ${start + next + 1} hazırlanıyor.${limitMessage}`);
          }
        });
        if (current()) {
          setState("idle");
          setMessage("Seslendirme tamamlandı.");
        }
      } catch (reason) {
        if (current()) {
          setState("error");
          const retry = { ...position, next };
          failed.current = retry;
          setFailedPosition(retry);
          setMessage(reason instanceof ReplayAudioPreparationDeadline ? reason.message
            : reason instanceof ReplaySynthesisDeadline || reason instanceof BrowserAudioInterrupted || reason instanceof ReplayAudioBufferDeadline
            ? `Bölüm ${start + next + 1}: ${reason.message} Bu bölümden yeniden deneyebilirsin.`
            : next ? `Bölüm ${start + next + 1} seslendirilemedi. Tamamlanan bölümler yeniden okunmayacak.`
            : `Bölüm ${start + next + 1} seslendirilemedi. Yerel ses sağlayıcısını kontrol edip yeniden dene.`);
        }
      } finally {
        if (current()) ref.current = null;
        session.abort.abort();
        await session.player.close().catch(() => undefined);
      }
    })();
  }

  const retryAvailable = Boolean(allowed && failedPosition && failedPosition.reply === reply);
  function retry(rate: number) {
    const position = failed.current;
    if (retryAvailable && position && position === failedPosition) run(position, rate);
  }
  return { state, message, play, stop, retry, retryAvailable,
    retryContinues: Boolean(failedPosition?.next), active: state === "preparing" || state === "playing" };
}
