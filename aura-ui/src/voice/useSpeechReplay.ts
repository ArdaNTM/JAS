import { useCallback, useEffect, useRef, useState } from "react";
import { speechReplayPlan, type ReplaySectionScope } from "./speechReplaySegments";
import { synthesizeLocalSpeech } from "../api/client";
import { BrowserAudioInterrupted, OrderedAudioPlayback, ReplayAudioEndDeadline } from "./orderedAudioPlayback";
import { prepareReplayAudio, ReplayAudioBufferDeadline, ReplayAudioPreparationDeadline } from "./replayAudioPreparation";
import { playLocalReplay } from "./replayPipeline";
import { boundedReplaySynthesis, ReplaySynthesisDeadline } from "./replaySynthesisDeadline";

export type ReplayRetryPreview = Readonly<{
  number: number;
  text: string;
  paused: boolean;
  hasFollowing: boolean;
}>;

type ReplayState = "idle" | "preparing" | "playing" | "error";
type ReplayChapter = { pauseRequested: boolean };
type ReplaySession = { abort: AbortController; player: OrderedAudioPlayback; reply: object; chapter: ReplayChapter | null };
type ReplayPosition = { reply: object; chunks: readonly string[]; bounded: boolean; start: number; next: number; paused?: boolean };

/** Replay only a deliberately selected response, without model inference or microphone capture. */
export function useSpeechReplay(allowed: boolean, reply: object | undefined) {
  const [state, setState] = useState<ReplayState>("idle");
  const [message, setMessage] = useState("");
  const ref = useRef<ReplaySession | null>(null);
  const [chapterControl, setChapterControl] = useState<{ chapter: ReplayChapter; pending: boolean } | null>(null);
  const scopeRef = useRef({ allowed, reply });
  scopeRef.current = { allowed, reply };
  const inScope = (expected: object) => scopeRef.current.allowed && scopeRef.current.reply === expected;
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
    setChapterControl(null);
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
    if (!allowed || !reply || !inScope(reply) || ref.current) return;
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

  function run(position: ReplayPosition, rate: number, singleChapter = false) {
    if (!allowed || ref.current || position.reply !== reply || !inScope(position.reply)) return;
    clearFailure();
    const { bounded, start } = position;
    const remaining = position.chunks.slice(position.next);
    const chunks = singleChapter ? remaining.slice(0, 1) : remaining;
    let next = position.next, parked = false;
    const session: ReplaySession = { abort: new AbortController(), player: new OrderedAudioPlayback(), reply: position.reply, chapter: null };
    ref.current = session;
    const current = () => ref.current === session && !session.abort.signal.aborted && inScope(session.reply);
    setState("preparing");
    const limitMessage = bounded ? " Bu okumaya sığmayan bölümler eklenmedi." : "";
    setMessage(`Bölüm ${start + next + 1} hazırlanıyor.${limitMessage}`);
    // Do this synchronously in the button gesture, before network/decoding awaits.
    const ready = prepareReplayAudio(() => session.player.prepare(), session.abort.signal);
    void (async () => {
      try {
        await ready;
        await playLocalReplay(chunks, chunk => boundedReplaySynthesis(signal => {
          if (!current()) throw new DOMException("Replay scope changed", "AbortError");
          return synthesizeLocalSpeech(chunk, signal);
        },
          session.abort.signal), (audio, scheduled) => {
          const bytes = Uint8Array.from(atob(audio.audio_base64), character => character.charCodeAt(0));
          return session.player.enqueue(new Blob([bytes], { type: audio.mime_type }), () => {
            if (!current()) return;
            if (next + 1 < position.next + chunks.length) {
              const chapter = { pauseRequested: false };
              session.chapter = chapter;
              setChapterControl({ chapter, pending: false });
            }
            scheduled();
            setState("playing");
            setMessage(`Bölüm ${start + next + 1} seslendiriliyor.${limitMessage}`);
          }, rate, { shouldStart: current, failOnInterruption: true, replayPreparation: { signal: session.abort.signal } });
        }, current, count => {
          next = position.next + count;
          parked = Boolean(session.chapter?.pauseRequested);
          session.chapter = null;
          setChapterControl(null);
          if (parked) return false;
          if (next < position.next + chunks.length) {
            setState("preparing");
            setMessage(`Bölüm ${start + next + 1} hazırlanıyor.${limitMessage}`);
          }
        });
        if (current()) {
          setState("idle");
          if ((parked || singleChapter) && next < position.chunks.length) {
            const continuation = { ...position, next, paused: true };
            failed.current = continuation;
            setFailedPosition(continuation);
            setMessage(`Bölüm ${start + next} tamamlandı. Sonraki bölümler bekliyor.`);
          } else setMessage(bounded ? "Bu okuma tamamlandı. Dinlemek istediğin başka bir bölüm varsa listeden seç." : "Seslendirme tamamlandı.");
        }
      } catch (reason) {
        if (current()) {
          setState("error");
          const retry = { ...position, next, paused: false };
          failed.current = retry;
          setFailedPosition(retry);
          setMessage(reason instanceof ReplayAudioPreparationDeadline ? reason.message
            : reason instanceof ReplaySynthesisDeadline || reason instanceof BrowserAudioInterrupted || reason instanceof ReplayAudioBufferDeadline || reason instanceof ReplayAudioEndDeadline
            ? `Bölüm ${start + next + 1}: ${reason.message} Bu bölümden yeniden deneyebilirsin.`
            : next ? `Bölüm ${start + next + 1} seslendirilemedi. Tamamlanan bölümler yeniden okunmayacak.`
            : `Bölüm ${start + next + 1} seslendirilemedi. Yerel ses sağlayıcısını kontrol edip yeniden dene.`);
        }
      } finally {
        if (ref.current === session) {
          ref.current = null;
          setChapterControl(null);
          if (!inScope(session.reply)) { setState("idle"); setMessage(""); }
        }
        session.abort.abort();
        await session.player.close().catch(() => undefined);
      }
    })();
  }

  const retryPosition = allowed && failedPosition && failedPosition.reply === reply ? failedPosition : null;
  const retryAvailable = Boolean(retryPosition);
  const retryPreview: ReplayRetryPreview | null = retryPosition ? {
    number: retryPosition.start + retryPosition.next + 1,
    text: retryPosition.chunks[retryPosition.next],
    paused: Boolean(retryPosition.paused),
    hasFollowing: retryPosition.next + 1 < retryPosition.chunks.length,
  } : null;
  function retry(rate: number, singleChapter = false) {
    const position = failed.current;
    if (retryAvailable && position && position === failedPosition &&
      (!singleChapter || (!position.paused && position.next + 1 < position.chunks.length))) run(position, rate, singleChapter);
  }
  function pauseAfterChapter() {
    const session = ref.current;
    if (!session || !chapterControl || chapterControl.chapter !== session.chapter ||
      session.chapter.pauseRequested || !inScope(session.reply)) return;
    session.chapter.pauseRequested = true;
    setChapterControl({ chapter: session.chapter, pending: true });
    setMessage("Bu bölüm bitince seslendirme duraklatılacak.");
  }
  const pauseAvailable = Boolean(allowed && reply && ref.current?.reply === reply && chapterControl);
  return { state, message, play, stop, retry, retryAvailable, retryPreview,
    pauseAfterChapter, pauseAvailable, pausePending: pauseAvailable && Boolean(chapterControl?.pending),
    retryContinues: Boolean(failedPosition?.next), active: state === "preparing" || state === "playing" };
}
