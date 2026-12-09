import type { ChatTurn } from "../components/ChatTranscript";
import { completeAcousticReplaySegments, MAX_ACOUSTIC_REPLAY_SEGMENTS } from "./acousticAnswerReplay.ts";

export type IncompleteVoiceReason = "cut" | "unavailable";
export type ReplyPlaybackOutcome = IncompleteVoiceReason | "ended";
export type ReplyPlaybackCallback = (outcome: ReplyPlaybackOutcome) => void;

const CLAIM_LIMIT = 32;
const HISTORY_FENCE_LIMIT = 80;

/** Tracks a playback ticket after scheduling too. A scheduled packet can still
 * be cut before its final sample, without proving any speaker output. */
export function createReplyContextClaims() {
  const active = new Map<string, { callback: ReplyPlaybackCallback; ended: boolean; acknowledged: boolean }>();
  const settle = (requestId: string, result: ReplyPlaybackOutcome) => {
    const claim = active.get(requestId);
    if (!claim) return;
    active.delete(requestId);
    claim.callback(result);
  };
  return {
    add(requestId: string, callback: ReplyPlaybackCallback, waitForAck = false) {
      if (active.has(requestId) || active.size >= CLAIM_LIMIT) return false;
      active.set(requestId, { callback, ended: false, acknowledged: !waitForAck });
      return true;
    },
    playbackEnded(requestId: string) {
      const claim = active.get(requestId);
      if (!claim) return;
      claim.ended = true;
      if (claim.acknowledged) settle(requestId, "ended");
    },
    acknowledge(requestId: string) {
      const claim = active.get(requestId);
      if (!claim) return;
      claim.acknowledged = true;
      if (claim.ended) settle(requestId, "ended");
    },
    retire(requestId: string, reason: IncompleteVoiceReason) { settle(requestId, reason); },
    clear(reason: IncompleteVoiceReason) {
      const claims = [...active.values()];
      active.clear();
      for (const claim of claims) claim.callback(reason);
    },
  };
}

/** A model terminal alone, a Piper ACK and start scheduling cannot qualify a
 * private voice response for later context. Each clip must report natural end. */
export function observeLiveReplyContext(
  accept: (spokenText: string, replaySegments: readonly string[] | null) => void, reject: (reason: IncompleteVoiceReason) => void,
) {
  const spoken: string[] = [];
  let replay: string[] | null = [];
  let selectedLength = 0;
  let remaining = 0;
  let textFinished = false;
  let outcome: "pending" | "ready" | "retired" = "pending";
  function maybeAccept() {
    if (outcome === "pending" && textFinished && spoken.length > 0 && !remaining) {
      outcome = "ready";
      accept(spoken.join(" ").slice(0, MAX_CONTEXT_MESSAGE_CHARS),
        replay === null ? null : completeAcousticReplaySegments(replay));
      replay = null;
    }
  }
  function abandon(reason: IncompleteVoiceReason) {
    if (outcome !== "pending") return;
    outcome = "retired";
    replay = null;
    reject(reason);
  }
  return {
    reserve(text: string): ReplyPlaybackCallback {
      if (outcome !== "pending" || textFinished) return () => {};
      // Store the exact speech selection, not raw model-only Markdown,
      // links or visual cues. Keep a bounded preview in reservation order.
      const slice = text.trim().slice(0, Math.max(0, MAX_CONTEXT_MESSAGE_CHARS - selectedLength));
      if (replay !== null) {
        if (slice !== text || replay.length >= MAX_ACOUSTIC_REPLAY_SEGMENTS) replay = null;
        else replay.push(slice);
      }
      spoken.push(slice);
      selectedLength += slice.length + 1;
      remaining++;
      let settled = false;
      return result => {
        if (settled || outcome !== "pending") return;
        settled = true;
        remaining--;
        if (result === "ended") maybeAccept();
        else abandon(result);
      };
    },
    completeText() {
      if (outcome !== "pending") return;
      textFinished = true;
      if (!selectedLength || spoken.every(value => !value)) abandon("unavailable");
      else maybeAccept();
    },
    abandon,
  };
}

/** A synchronous fence bridges pending React history updates. The bound is
 * greater than the in-memory history window; no user text is duplicated here. */
export function createVoiceContextFence() {
  const retired = new Set<string>();
  const ready = new Map<string, string>();
  function trimOld(records: Set<string> | Map<string, string>) {
    if (records.size > HISTORY_FENCE_LIMIT) {
      const earliest = records.keys().next().value;
      if (earliest !== undefined) records.delete(earliest);
    }
  }
  return {
    admit(replyId: string, spokenText: string) {
      if (retired.has(replyId) || ready.has(replyId) || !spokenText.trim()) return false;
      ready.set(replyId, spokenText.slice(0, MAX_CONTEXT_MESSAGE_CHARS));
      trimOld(ready);
      return true;
    },
    retire(replyId: string) {
      if (retired.has(replyId)) return false;
      ready.delete(replyId);
      retired.add(replyId);
      trimOld(retired);
      return true;
    },
    clearAdmissionPreviews() { ready.clear(); },
    releaseRenderedAdmissions(turns: readonly ChatTurn[]) {
      // Only the in-flight React bridge needs a copy. Once the scoped
      // history renders it, retire the duplicate from the fence itself.
      for (const turn of turns) {
        if (turn.role === "assistant" && turn.voiceContext === "ready" && turn.conversationReplyId) {
          ready.delete(turn.conversationReplyId);
        }
      }
    },
    contextText(turn: ChatTurn) {
      if (turn.role === "assistant" && turn.conversationReplyId && turn.voiceContext) {
        return turn.voiceContextText ?? ready.get(turn.conversationReplyId) ?? "";
      }
      return turn.content;
    },
    acceptsDelta(turn: ChatTurn) {
      return !turn.excludedFromContext && !(turn.conversationReplyId && retired.has(turn.conversationReplyId));
    },
    accepts(turn: ChatTurn) {
      if (turn.excludedFromContext || (turn.conversationReplyId && retired.has(turn.conversationReplyId))) return false;
      return turn.voiceContext !== "pending" || Boolean(turn.conversationReplyId && ready.has(turn.conversationReplyId));
    },
  };
}

export function pruneIncompleteVoicePair(
  turns: ChatTurn[], replyId: string, label: string,
): ChatTurn[] {
  return turns.flatMap(turn => {
    if (turn.conversationReplyId !== replyId) return [turn];
    if (turn.acousticSessionId) return [];
    return [{
      ...turn, excludedFromContext: true,
      ...(turn.id === replyId && turn.role === "assistant" ? { content: label, voiceContextText: undefined } : {}),
    }];
  });
}

type HistoryMessage = Readonly<{ role: "user" | "assistant"; content: string }>;
const MAX_CONTEXT_MESSAGES = 8;
const MAX_CONTEXT_MESSAGE_CHARS = 4_000;

/** Context predicates determine eligibility; this builder determines shape.
 * Never shift the request window through half a paired conversation. */
export function pairedConversationHistory(
  turns: readonly ChatTurn[], acousticSessionId: string | null | undefined,
  eligible: (turn: ChatTurn) => boolean, contextText: (turn: ChatTurn) => string = turn => turn.content,
): HistoryMessage[] {
  const valid = turns.filter(turn => turn.conversation && eligible(turn)
    && (turn.acousticSessionId ?? null) === (acousticSessionId ?? null));
  const occurrences = new Map<string, number>();
  for (const turn of valid) {
    if (turn.conversationReplyId) occurrences.set(turn.conversationReplyId, (occurrences.get(turn.conversationReplyId) ?? 0) + 1);
  }
  const pairs: [HistoryMessage, HistoryMessage][] = [];
  for (let index = 0; index + 1 < valid.length; index++) {
    const user = valid[index], assistant = valid[index + 1];
    const id = assistant.conversationReplyId;
    if (!id || occurrences.get(id) !== 2 || user.role !== "user" || assistant.role !== "assistant"
        || user.conversationReplyId !== id || user.id === id || assistant.id !== id) continue;
    const userText = contextText(user), assistantText = contextText(assistant);
    if (!userText.trim() || !assistantText.trim()) continue;
    pairs.push([
      { role: "user", content: userText.slice(0, MAX_CONTEXT_MESSAGE_CHARS) },
      { role: "assistant", content: assistantText.slice(0, MAX_CONTEXT_MESSAGE_CHARS) },
    ]);
    index++;
  }
  return pairs.slice(-MAX_CONTEXT_MESSAGES / 2).flat();
}
