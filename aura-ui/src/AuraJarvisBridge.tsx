import { useEffect, useRef } from "react";

import { AuraApiError, respondAsAssistant, streamAssistantResponse, synthesizeLocalSpeech } from "./api/client";
import { isLiveVoiceFailure } from "./voice/liveVoiceStatus";
import { acceptsReplacementVoiceTurn, createSilentVoiceRetirement, REPLACE_WAITING_VOICE_TURN } from "./voice/replacementVoiceTurn";
import { observeReplyAudioBatch, type ReplyAudioListener, type ReplyBeforeStartOutcome, type PendingVoiceClipRetirement } from "./voice/replyAudioDelivery";
import { observeLiveReplyContext, type ReplyPlaybackCallback, type IncompleteVoiceReason } from "./voice/replyContextClaims";
import { OrderedAudioPlayback } from "./voice/orderedAudioPlayback";
import { observeConversationReply, type ConversationReplyProbe, type ConversationReplyTiming, type FirstReplyScheduleEvidence } from "./voice/conversationReplyTiming";

import { firstStreamSpeech } from "./voice/earlyReplySpeech";
import { completedAcousticSpeech, finishVoiceAtLimit } from "./voice/replySpeechSelection.mjs";
import { speechChunks } from "./voice/speechPresentation";
import { acceptsScopedAcousticReplay, type ScopedAcousticReplay } from "./voice/acousticAnswerReplay";

type ReplyStatus = "processing" | "ready" | "speaking" | "partial" | "interrupted" | "error";

type AuraJarvisBridgeProps = {
  directive?: string;
  researchOutput?: unknown;
  conversationOnly?: boolean;
  requestId?: number;
  replyIdentity?: string | null;
  onStatus?: (status: ReplyStatus, errorMessage?: string, degraded?: boolean, owner?: string | null) => void;
  speakThroughSession?: (text: string, onDispatch?: () => void, expectedSessionId?: string, onScheduled?: (evidence?: FirstReplyScheduleEvidence) => void, onDelivery?: ReplyAudioListener, onPlaybackOutcome?: ReplyPlaybackCallback, onAcknowledged?: () => void, acousticReplyScope?: string, onConfirmedClipRetirement?: (outcome: ReplyBeforeStartOutcome) => void, registerPendingRetirement?: (retire: PendingVoiceClipRetirement) => void, onGraphSignal?: (ms: number) => void) => Promise<boolean>;
  stopSessionSpeech?: (expectedSessionId?: string) => Promise<void>;
  replyProbe?: ConversationReplyProbe;
  onReplyTiming?: (probe: ConversationReplyProbe, timing: ConversationReplyTiming | null) => void;
  onVoiceLimit?: (probe: ConversationReplyProbe, completePrefix: string) => void;
  onVoiceIncomplete?: (probe: ConversationReplyProbe, reason: IncompleteVoiceReason) => void;
  onVoiceContextReady?: (probe: ConversationReplyProbe, spokenText: string, replaySegments: readonly string[] | null) => void;
  localAcousticReplay?: ScopedAcousticReplay;
  sessionActive?: boolean;
  speechSessionId?: string | null;
  enableSpeech?: boolean;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  onDelta?: (delta: string, owner?: string | null) => void;
  onPrivateModelActivity?: (owner: string) => void;
};

export default function AuraJarvisBridge({
  directive,
  researchOutput,
  conversationOnly = false,
  requestId = 0,
  replyIdentity,
  onStatus,
  speakThroughSession,
  stopSessionSpeech,
  sessionActive = false,
  speechSessionId,
  enableSpeech = false,
  history = [],
  onDelta,
  onPrivateModelActivity,
  replyProbe,
  onReplyTiming,
  onVoiceLimit,
  onVoiceIncomplete,
  onVoiceContextReady,
  localAcousticReplay,
}: AuraJarvisBridgeProps) {
  const latest = useRef({ directive, researchOutput, conversationOnly, replyIdentity, onStatus, speakThroughSession, stopSessionSpeech, sessionActive, speechSessionId, enableSpeech, history, onDelta, onPrivateModelActivity, replyProbe, onReplyTiming, onVoiceLimit, onVoiceIncomplete, onVoiceContextReady, localAcousticReplay });
  latest.current = { directive, researchOutput, conversationOnly, replyIdentity, onStatus, speakThroughSession, stopSessionSpeech, sessionActive, speechSessionId, enableSpeech, history, onDelta, onPrivateModelActivity, replyProbe, onReplyTiming, onVoiceLimit, onVoiceIncomplete, onVoiceContextReady, localAcousticReplay };
  useEffect(() => {
    const { directive, researchOutput, conversationOnly, replyIdentity, onStatus, speakThroughSession, stopSessionSpeech, sessionActive, speechSessionId, enableSpeech, history, onDelta, onPrivateModelActivity, replyProbe, onReplyTiming, onVoiceLimit, onVoiceIncomplete, onVoiceContextReady, localAcousticReplay } = latest.current;
    if (requestId <= 0 || !directive?.trim()) return;

    const publishStatus = (status: ReplyStatus, message?: string, degraded?: boolean) =>
      onStatus?.(status, message, degraded, replyIdentity);
    const abort = new AbortController();
    const speechAbort = new AbortController();
    let cancelled = false;
    const playback = new OrderedAudioPlayback();
    const delivery = observeReplyAudioBatch(speechAbort.signal);
    const replyTiming = !localAcousticReplay && conversationOnly && replyProbe && onReplyTiming
      ? observeConversationReply(replyProbe.acceptedAt, () => performance.now(), timing => onReplyTiming(replyProbe, timing), replyProbe.acousticCapture)
      : null;
    let speechDispatched = false;
    const silentRetirement = createSilentVoiceRetirement();
    let finished = false;
    const cancelTurn = () => {
      cancelled = true;
      replyTiming?.cancel();
      abort.abort();
      speechAbort.abort();
      playback.cancel();
    };
    const voiceContext = !localAcousticReplay && conversationOnly && replyProbe && onVoiceIncomplete && onVoiceContextReady
      ? observeLiveReplyContext((spoken, replaySegments) => {
        replyTiming?.qualifyPlayback();
        onVoiceContextReady(replyProbe, spoken, replaySegments);
      }, reason => {
        replyTiming?.rejectPlayback();
        onVoiceIncomplete(replyProbe, reason);
      })
      : undefined;
    const bargeIn = (event: Event) => {
      const session = (event as CustomEvent<{ sessionId?: string | null }>).detail?.sessionId;
      if (session && (replyProbe?.sessionId ?? speechSessionId) !== session) return;
      // Post-scheduling cuts are correlated by their individual playback
      // tickets. An idle session stop cannot reclassify a completed reply.
      if (cancelled || finished) return;
      voiceContext?.abandon("cut");
      cancelTurn();
      publishStatus("interrupted");
    };
    const replaceWhileWaiting = (event: Event) => {
      // Only a real acoustic reply carrying both the capture context and
      // exact session/reply credentials is replaceable here. Once the first
      // synthesis POST has started, require negotiated proof that *every*
      // issued clip is still unscheduled. An HTTP ACK can release siblings
      // without saying anything about whether the browser played the first.
      if (!acceptsReplacementVoiceTurn(event,
        sessionActive && conversationOnly && replyProbe?.acousticCapture ? replyProbe : undefined,
        { cancelled, speechDispatched: speechDispatched && !silentRetirement.hasClips(), finished })) return;
      if (speechDispatched && (!speechEnabled() || !silentRetirement.retire())) return;
      event.preventDefault();
      voiceContext?.abandon("cut");
      cancelTurn();
    };
    let muted = false;
    const mute = () => {
      muted = true;
      voiceContext?.abandon("cut");
      speechAbort.abort();
      playback.cancel();
    };
    window.addEventListener("aura:voice-barge-in", bargeIn);
    window.addEventListener(REPLACE_WAITING_VOICE_TURN, replaceWhileWaiting);
    window.addEventListener("aura:voice-mute", mute);
    let invalidatedSpeech = false;
    let modelStreamOpen = false;
    let confirmedFirstClipFailure = false;
    let continuationDispatched = false;
    const speechEnabled = () => enableSpeech && !cancelled && !muted && !invalidatedSpeech && latest.current.enableSpeech;
    async function speakSegment(segment: string): Promise<void> {
      if (!speechEnabled()) return;
      const firstSegment = !speechDispatched;
      speechDispatched = true;
      const contextOutcome = voiceContext?.reserve(segment);
      const playbackOutcome = contextOutcome && firstSegment && replyProbe?.acousticCapture
        ? (outcome: Parameters<typeof contextOutcome>[0]) => {
          if (outcome === "ended" && speechEnabled()) replyTiming?.observeFirstPlaybackEnd();
          contextOutcome(outcome);
        } : contextOutcome;
      if (sessionActive && speakThroughSession) {
        if (!firstSegment) continuationDispatched = true;
        const mark = delivery.reserve();
        try {
          const accepted = await speakThroughSession(segment, () => {
            if (speechEnabled()) replyTiming?.dispatch();
          }, replyProbe?.sessionId ?? speechSessionId ?? undefined, firstSegment && replyProbe?.acousticCapture
            ? evidence => { if (speechEnabled()) replyTiming?.browserScheduled(evidence); } : undefined, mark, playbackOutcome,
          firstSegment ? () => { if (speechEnabled()) replyTiming?.confirmSpeech(); } : undefined,
          replyProbe?.acousticCapture ? replyProbe.replyId : undefined,
          firstSegment && replyProbe?.acousticCapture ? outcome => {
            if (!modelStreamOpen || !speechEnabled()) return;
            // Retire only the still-open reply whose exact first clip
            // failed before scheduling. A valid ACK can release the next
            // clip before the first event arrives; don't cut that output.
            if (outcome === "unavailable" && continuationDispatched) return;
            if (outcome === "interrupted") {
              voiceContext?.abandon("cut");
              cancelTurn();
              publishStatus("interrupted");
            } else {
              confirmedFirstClipFailure = true;
              invalidatedSpeech = true;
              abort.abort();
            }
          } : undefined,
          replyProbe?.acousticCapture ? silentRetirement.add : undefined,
          firstSegment && replyProbe?.acousticCapture ? ms => {
            if (speechEnabled()) replyTiming?.observeFirstGraphSignal(ms);
          } : undefined);
          if (!speechEnabled()) { mark("interrupted"); playbackOutcome?.("cut"); return; }
          if (!accepted) throw new Error("Ses oturumu bu yanıtı oynatamadı.");
        } catch (error) {
          mark("unavailable");
          playbackOutcome?.("unavailable");
          throw error;
        }
      } else {
        const audio = await synthesizeLocalSpeech(segment, speechAbort.signal);
        if (!speechEnabled()) return;
        const bytes = Uint8Array.from(atob(audio.audio_base64), ch => ch.charCodeAt(0));
        await playback.enqueue(new Blob([bytes], { type: audio.mime_type }), () => {
          if (speechEnabled()) publishStatus("speaking");
        }, 1, { shouldStart: speechEnabled, guardReplyPlayback: true,
          onNaturalEnd: () => playbackOutcome?.("ended") });
      }
    }
    const nativeVoice = Boolean(sessionActive && replyProbe);
    const liveSessionReply = Boolean(nativeVoice && speakThroughSession);
    const privateAcousticReply = Boolean(conversationOnly && liveSessionReply && replyProbe?.acousticCapture
      && replyIdentity && replyProbe.replyId === replyIdentity && replyProbe.sessionId === speechSessionId);
    const run = async () => {
      publishStatus("processing");
      let inferred = false;
      let observedDeliveryError: string | null = null;
      let consumed = 0;
      let earlySpeech: Promise<boolean> | null = null;
      let earlySegments = 0;
      // Do not backlog the entire response: allow at most three complete
      // speculative sentences only for a measured live voice turn.
      const earlyLimit = liveSessionReply ? 3 : 1;
      function reserveEarlySpeech(reply: string) {
        while (earlySegments < earlyLimit && speechEnabled()) {
          const initial = firstStreamSpeech(reply.slice(consumed), liveSessionReply && earlySegments === 0,
            liveSessionReply && earlySegments === 0 && Boolean(replyProbe?.acousticCapture));
          if (!initial) break;
          consumed += initial.consumed;
          earlySegments++;
          // There must never be overlapping Piper calls. Re-check the cut/
          // mute gate after each await, before a queued sentence can dispatch.
          const speakNext = () => speakSegment(initial.text).then(() => true, () => false);
          earlySpeech = earlySpeech
            ? earlySpeech.then(previousOk => previousOk && speechEnabled() ? speakNext() : previousOk)
            : speakNext();
        }
      }
      try {
        let reply = "";
        let reachedLimit = false;
        if (localAcousticReplay) {
          const scoped = acceptsScopedAcousticReplay(localAcousticReplay, {
            replyId: replyIdentity,
            sessionId: speechSessionId,
            confirmed: Boolean(conversationOnly && liveSessionReply && replyProbe?.acousticCapture
              && replyProbe.replyId === replyIdentity && replyProbe.sessionId === speechSessionId),
          });
          // A stale/halted repeat must never fall back to another output
          // device or infer from text just because its session has ended.
          if (!scoped || !speechEnabled()) throw new Error("Önceki yanıt için ses oturumu açık değil.");
          inferred = true;
        } else if (conversationOnly) {
          modelStreamOpen = true;
          let privateModelActive = false;
          const terminal = await streamAssistantResponse(directive.trim(), null, (delta) => {
            if (cancelled || confirmedFirstClipFailure) return;
            reply += delta;
            replyTiming?.delta(delta);
            if (privateAcousticReply && replyIdentity) {
              // No unspoken token stream enters the hidden React transcript.
              // Local selection/timing still sees every token; only naturally
              // completed, accepted playback can supply later conversation.
              if (!privateModelActive && delta.trim()) {
                privateModelActive = true;
                onPrivateModelActivity?.(replyIdentity);
              }
            } else onDelta?.(delta, replyIdentity);
            reserveEarlySpeech(reply);
          }, abort.signal, history, true, nativeVoice, Boolean(replyProbe?.acousticCapture))
            .finally(() => { modelStreamOpen = false; });
          if (confirmedFirstClipFailure) throw new Error("İlk cümle seslendirilemedi.");
          reachedLimit = nativeVoice && terminal?.finish_reason === "length";
        } else {
          const result = await respondAsAssistant(directive.trim(), researchOutput, history, abort.signal);
          if (cancelled) return;
          if (result.degraded) {
            publishStatus("error", "Yerel dil modeli kullanılamıyor.", true);
            return;
          }
          reply = result.assistant_reply ?? "";
          if (reply.trim()) onDelta?.(reply, replyIdentity);
        }
        if (cancelled) return;
        if (!localAcousticReplay && !reply.trim()) throw new Error("Yerel model boş yanıt üretti.");
        if (!reachedLimit) replyTiming?.completeText();
        else replyTiming?.limitText();
        inferred = true;
        const limited = reachedLimit ? finishVoiceAtLimit(reply, consumed, Boolean(liveSessionReply && replyProbe?.acousticCapture)) : null;
        if (limited && replyProbe) onVoiceLimit?.(replyProbe, limited.completePrefix);
        if (earlySpeech && !await earlySpeech && speechEnabled()) {
          throw new Error("İlk cümle seslendirilemedi.");
        }
        if (speechEnabled()) {
          const segments = localAcousticReplay?.segments ?? limited?.segments ?? (consumed > 0
            ? speechChunks(reply.slice(consumed), 420)
            : liveSessionReply && replyProbe?.acousticCapture && !reachedLimit
              ? completedAcousticSpeech(reply, 420)
              : speechChunks(reply, 420));
          for (const segment of segments) {
            if (!speechEnabled()) break;
            await speakSegment(segment);
          }
        }
        if (!reachedLimit && !cancelled && !muted) voiceContext?.completeText();
        // Await scheduling evidence only after provider dispatch, never
        // inside the Piper chain. The next sentence may already be decoding.
        const outcome = await delivery.complete();
        if ((outcome === "partial" || outcome === "unavailable") && speechEnabled()) {
          observedDeliveryError = outcome === "partial"
            ? "Yanıt sesinin bir bölümü oynatılamadı."
            : "Yanıt sesi oynatılamadı.";
          throw new Error(observedDeliveryError);
        }
        if (!cancelled) {
          if (limited) publishStatus("partial", limited.completePrefix
            ? "Yanıt kısa kesildi. İstersen daha kısa bir yanıt iste."
            : "Yanıt yarım kaldı; seslendirilecek tamamlanmış bir cümle yok.");
          else publishStatus("ready");
        }
      } catch (error) {
        if (!cancelled && !inferred && earlySpeech && !confirmedFirstClipFailure) {
          // A failed text stream cannot leave a speculative sentence queued.
          invalidatedSpeech = true;
          speechAbort.abort();
          playback.cancel();
          const session = replyProbe?.sessionId ?? speechSessionId;
          if (sessionActive && session) void stopSessionSpeech?.(session);
        }
        if (!cancelled && !(inferred && muted)) {
          voiceContext?.abandon("unavailable");
          const degraded = !inferred && error instanceof AuraApiError && error.status === 503;
          const specificFailure = !inferred && error instanceof AuraApiError && isLiveVoiceFailure(error.code);
          const message = confirmedFirstClipFailure
            ? "İlk yanıt sesi oynatılamadı."
            : localAcousticReplay ? "Önceki sesli yanıt tekrar oynatılamadı."
            : conversationOnly
            ? inferred ? observedDeliveryError ?? "Yanıt metni hazır, ancak seslendirilemedi."
              : specificFailure ? error.message : "Yerel modelden yanıt alınamadı."
            : degraded ? "Yerel dil modeli kullanılamıyor." :
              error instanceof Error ? error.message : "Sesli yanıt başarısız oldu.";
          publishStatus("error", message, degraded);
        } else if (!cancelled) {
          publishStatus("ready");
        }
      } finally {
        speechAbort.abort();
        finished = true;
        await playback.close().catch(() => undefined);
      }
    };
    void run();
    return () => {
      window.removeEventListener("aura:voice-barge-in", bargeIn);
      window.removeEventListener(REPLACE_WAITING_VOICE_TURN, replaceWhileWaiting);
      window.removeEventListener("aura:voice-mute", mute);
      cancelled = true;
      abort.abort();
      speechAbort.abort();
      playback.cancel();
      void playback.close().catch(() => undefined);
    };
  }, [requestId]);

  return null;
}
