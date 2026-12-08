import { useEffect, useRef } from "react";

import { AuraApiError, respondAsAssistant, streamAssistantResponse, synthesizeLocalSpeech } from "./api/client";
import { isLiveVoiceFailure } from "./voice/liveVoiceStatus";
import { acceptsReplacementVoiceTurn, REPLACE_WAITING_VOICE_TURN } from "./voice/replacementVoiceTurn";
import { observeReplyAudioBatch, type ReplyAudioListener } from "./voice/replyAudioDelivery";
import { OrderedAudioPlayback } from "./voice/orderedAudioPlayback";
import { observeConversationReply, type ConversationReplyProbe, type ConversationReplyTiming } from "./voice/conversationReplyTiming";

import { firstStreamSpeech } from "./voice/earlyReplySpeech";
import { finishVoiceAtLimit } from "./voice/replySpeechSelection.mjs";
import { speechChunks } from "./voice/speechPresentation";

type AuraJarvisBridgeProps = {
  directive?: string;
  researchOutput?: unknown;
  conversationOnly?: boolean;
  requestId?: number;
  onStatus?: (
    status: "processing" | "ready" | "speaking" | "partial" | "error",
    errorMessage?: string,
    degraded?: boolean,
  ) => void;
  speakThroughSession?: (text: string, onDispatch?: () => void, expectedSessionId?: string, onScheduled?: () => void, onDelivery?: ReplyAudioListener) => Promise<boolean>;
  stopSessionSpeech?: (expectedSessionId?: string) => Promise<void>;
  replyProbe?: ConversationReplyProbe;
  onReplyTiming?: (probe: ConversationReplyProbe, timing: ConversationReplyTiming | null) => void;
  onVoiceLimit?: (probe: ConversationReplyProbe, completePrefix: string) => void;
  sessionActive?: boolean;
  speechSessionId?: string | null;
  enableSpeech?: boolean;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  onDelta?: (delta: string) => void;
};

export default function AuraJarvisBridge({
  directive,
  researchOutput,
  conversationOnly = false,
  requestId = 0,
  onStatus,
  speakThroughSession,
  stopSessionSpeech,
  sessionActive = false,
  speechSessionId,
  enableSpeech = false,
  history = [],
  onDelta,
  replyProbe,
  onReplyTiming,
  onVoiceLimit,
}: AuraJarvisBridgeProps) {
  const latest = useRef({ directive, researchOutput, conversationOnly, onStatus, speakThroughSession, stopSessionSpeech, sessionActive, speechSessionId, enableSpeech, history, onDelta, replyProbe, onReplyTiming, onVoiceLimit });
  latest.current = { directive, researchOutput, conversationOnly, onStatus, speakThroughSession, stopSessionSpeech, sessionActive, speechSessionId, enableSpeech, history, onDelta, replyProbe, onReplyTiming, onVoiceLimit };
  useEffect(() => {
    const { directive, researchOutput, conversationOnly, onStatus, speakThroughSession, stopSessionSpeech, sessionActive, speechSessionId, enableSpeech, history, onDelta, replyProbe, onReplyTiming, onVoiceLimit } = latest.current;
    if (requestId <= 0 || !directive?.trim()) return;

    const abort = new AbortController();
    const speechAbort = new AbortController();
    let cancelled = false;
    const playback = new OrderedAudioPlayback();
    const delivery = observeReplyAudioBatch(speechAbort.signal);
    const replyTiming = conversationOnly && replyProbe && onReplyTiming
      ? observeConversationReply(replyProbe.acceptedAt, () => performance.now(), timing => onReplyTiming(replyProbe, timing), replyProbe.acousticCapture)
      : null;
    let speechDispatched = false;
    let finished = false;
    const cancelTurn = () => {
      cancelled = true;
      replyTiming?.cancel();
      abort.abort();
      speechAbort.abort();
      playback.cancel();
    };
    const bargeIn = () => {
      cancelTurn();
      onStatus?.("ready");
    };
    const replaceWhileWaiting = (event: Event) => {
      // Only a real acoustic reply carrying both the capture context and
      // exact session/reply credentials is replaceable here. Once synthesis
      // starts, the existing explicit interruption and echo guards own it.
      if (!acceptsReplacementVoiceTurn(event,
        sessionActive && conversationOnly && replyProbe?.acousticCapture ? replyProbe : undefined,
        { cancelled, speechDispatched, finished })) return;
      event.preventDefault();
      cancelTurn();
    };
    let muted = false;
    const mute = () => { muted = true; speechAbort.abort(); playback.cancel(); };
    window.addEventListener("aura:voice-barge-in", bargeIn);
    window.addEventListener(REPLACE_WAITING_VOICE_TURN, replaceWhileWaiting);
    window.addEventListener("aura:voice-mute", mute);
    let invalidatedSpeech = false;
    const speechEnabled = () => enableSpeech && !cancelled && !muted && !invalidatedSpeech && latest.current.enableSpeech;
    async function speakSegment(segment: string): Promise<void> {
      if (!speechEnabled()) return;
      speechDispatched = true;
      if (sessionActive && speakThroughSession) {
        const mark = delivery.reserve();
        try {
          const accepted = await speakThroughSession(segment, () => {
            if (speechEnabled()) replyTiming?.dispatch();
          }, replyProbe?.sessionId ?? speechSessionId ?? undefined, replyProbe?.acousticCapture
            ? () => { if (speechEnabled()) replyTiming?.browserScheduled(); } : undefined, mark);
          if (!speechEnabled()) { mark("interrupted"); return; }
          if (!accepted) throw new Error("Ses oturumu bu yanıtı oynatamadı.");
          replyTiming?.confirmSpeech();
        } catch (error) {
          mark("unavailable");
          throw error;
        }
      } else {
        const audio = await synthesizeLocalSpeech(segment, speechAbort.signal);
        if (!speechEnabled()) return;
        const bytes = Uint8Array.from(atob(audio.audio_base64), ch => ch.charCodeAt(0));
        await playback.enqueue(new Blob([bytes], { type: audio.mime_type }), () => {
          if (speechEnabled()) onStatus?.("speaking");
        }, 1, { shouldStart: speechEnabled, guardReplyPlayback: true });
      }
    }
    const nativeVoice = Boolean(sessionActive && replyProbe);
    const liveSessionReply = Boolean(nativeVoice && speakThroughSession);
    const run = async () => {
      onStatus?.("processing");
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
          const initial = firstStreamSpeech(reply.slice(consumed));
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
        if (conversationOnly) {
          const terminal = await streamAssistantResponse(directive.trim(), null, (delta) => {
            if (cancelled) return;
            reply += delta;
            replyTiming?.delta(delta);
            onDelta?.(delta);
            reserveEarlySpeech(reply);
          }, abort.signal, history, true, nativeVoice);
          reachedLimit = nativeVoice && terminal?.finish_reason === "length";
        } else {
          const result = await respondAsAssistant(directive.trim(), researchOutput, history, abort.signal);
          if (cancelled) return;
          if (result.degraded) {
            onStatus?.("error", "Yerel dil modeli kullanılamıyor.", true);
            return;
          }
          reply = result.assistant_reply ?? "";
          if (reply.trim()) onDelta?.(reply);
        }
        if (cancelled) return;
        if (!reply.trim()) throw new Error("Yerel model boş yanıt üretti.");
        if (!reachedLimit) replyTiming?.completeText();
        else replyTiming?.limitText();
        inferred = true;
        const limited = reachedLimit ? finishVoiceAtLimit(reply, consumed) : null;
        if (limited && replyProbe) onVoiceLimit?.(replyProbe, limited.completePrefix);
        if (earlySpeech && !await earlySpeech && speechEnabled()) {
          throw new Error("İlk cümle seslendirilemedi.");
        }
        if (speechEnabled()) {
          const segments = limited?.segments ?? (consumed > 0
            ? speechChunks(reply.slice(consumed), 420)
            : speechChunks(reply, 420));
          for (const segment of segments) {
            if (!speechEnabled()) break;
            await speakSegment(segment);
          }
        }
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
          if (limited) onStatus?.("partial", limited.completePrefix
            ? "Yanıt kısa kesildi. İstersen daha kısa bir yanıt iste."
            : "Yanıt yarım kaldı; seslendirilecek tamamlanmış bir cümle yok.");
          else onStatus?.("ready");
        }
      } catch (error) {
        if (!cancelled && !inferred && earlySpeech) {
          // A failed text stream cannot leave a speculative sentence queued.
          invalidatedSpeech = true;
          speechAbort.abort();
          playback.cancel();
          const session = replyProbe?.sessionId ?? speechSessionId;
          if (sessionActive && session) void stopSessionSpeech?.(session);
        }
        if (!cancelled && !(inferred && muted)) {
          const degraded = !inferred && error instanceof AuraApiError && error.status === 503;
          const specificFailure = !inferred && error instanceof AuraApiError && isLiveVoiceFailure(error.code);
          const message = conversationOnly
            ? inferred ? observedDeliveryError ?? "Yanıt metni hazır, ancak seslendirilemedi."
              : specificFailure ? error.message : "Yerel modelden yanıt alınamadı."
            : degraded ? "Yerel dil modeli kullanılamıyor." :
              error instanceof Error ? error.message : "Sesli yanıt başarısız oldu.";
          onStatus?.("error", message, degraded);
        } else if (!cancelled) {
          onStatus?.("ready");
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
