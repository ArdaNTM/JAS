import { useEffect, useRef } from "react";

import { AuraApiError, respondAsAssistant, streamAssistantResponse, synthesizeLocalSpeech } from "./api/client";
import { OrderedAudioPlayback } from "./voice/orderedAudioPlayback";
import { observeConversationReply, type ConversationReplyProbe, type ConversationReplyTiming } from "./voice/conversationReplyTiming";

import { speechChunks } from "./voice/speechPresentation";

type AuraJarvisBridgeProps = {
  directive?: string;
  researchOutput?: unknown;
  conversationOnly?: boolean;
  requestId?: number;
  onStatus?: (
    status: "processing" | "ready" | "speaking" | "error",
    errorMessage?: string,
    degraded?: boolean,
  ) => void;
  speakThroughSession?: (text: string, onDispatch?: () => void, expectedSessionId?: string) => Promise<boolean>;
  replyProbe?: ConversationReplyProbe;
  onReplyTiming?: (probe: ConversationReplyProbe, timing: ConversationReplyTiming | null) => void;
  sessionActive?: boolean;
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
  sessionActive = false,
  enableSpeech = false,
  history = [],
  onDelta,
  replyProbe,
  onReplyTiming,
}: AuraJarvisBridgeProps) {
  const latest = useRef({ directive, researchOutput, conversationOnly, onStatus, speakThroughSession, sessionActive, enableSpeech, history, onDelta, replyProbe, onReplyTiming });
  latest.current = { directive, researchOutput, conversationOnly, onStatus, speakThroughSession, sessionActive, enableSpeech, history, onDelta, replyProbe, onReplyTiming };
  useEffect(() => {
    const { directive, researchOutput, conversationOnly, onStatus, speakThroughSession, sessionActive, enableSpeech, history, onDelta, replyProbe, onReplyTiming } = latest.current;
    if (requestId <= 0 || !directive?.trim()) return;

    const abort = new AbortController();
    const speechAbort = new AbortController();
    let cancelled = false;
    const playback = new OrderedAudioPlayback();
    const replyTiming = conversationOnly && replyProbe && onReplyTiming
      ? observeConversationReply(replyProbe.acceptedAt, () => performance.now(), timing => onReplyTiming(replyProbe, timing))
      : null;
    const bargeIn = () => {
      cancelled = true;
      replyTiming?.cancel();
      abort.abort();
      speechAbort.abort();
      playback.cancel();
      onStatus?.("ready");
    };
    let muted = false;
    const mute = () => { muted = true; speechAbort.abort(); playback.cancel(); };
    window.addEventListener("aura:voice-barge-in", bargeIn);
    window.addEventListener("aura:voice-mute", mute);
    const run = async () => {
      onStatus?.("processing");
      let inferred = false;
      try {
        let reply = "";
        if (conversationOnly) {
          await streamAssistantResponse(directive.trim(), null, (delta) => {
            if (cancelled) return;
            reply += delta;
            replyTiming?.delta(delta);
            onDelta?.(delta);
          }, abort.signal, history, true);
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
        replyTiming?.completeText();
        inferred = true;
        if (enableSpeech && !muted && latest.current.enableSpeech) {
          for (const segment of speechChunks(reply, 420)) {
            if (cancelled) return;
            if (muted || !latest.current.enableSpeech) break;
            if (sessionActive && speakThroughSession) {
              const accepted = await speakThroughSession(segment, () => { if (!cancelled && !muted) replyTiming?.dispatch(); }, replyProbe?.sessionId);
              if (cancelled) return;
              if (muted) break;
              if (!accepted) throw new Error("Ses oturumu bu yanıtı oynatamadı.");
              replyTiming?.confirmSpeech();
            } else {
              const audio = await synthesizeLocalSpeech(segment, speechAbort.signal);
              if (cancelled) return;
              if (muted || !latest.current.enableSpeech) break;
              const bytes = Uint8Array.from(atob(audio.audio_base64), ch => ch.charCodeAt(0));
              await playback.enqueue(new Blob([bytes], { type: audio.mime_type }), () => onStatus?.("speaking"));
            }
          }
        }
        if (!cancelled) onStatus?.("ready");
      } catch (error) {
        if (!cancelled && !(inferred && muted)) {
          const degraded = !inferred && error instanceof AuraApiError && error.status === 503;
          const message = conversationOnly
            ? inferred ? "Yanıt metni hazır, ancak seslendirilemedi." : "Yerel modelden yanıt alınamadı."
            : degraded ? "Yerel dil modeli kullanılamıyor." :
              error instanceof Error ? error.message : "Sesli yanıt başarısız oldu.";
          onStatus?.("error", message, degraded);
        } else if (!cancelled) {
          onStatus?.("ready");
        }
      } finally {
        await playback.close().catch(() => undefined);
      }
    };
    void run();
    return () => {
      window.removeEventListener("aura:voice-barge-in", bargeIn);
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
