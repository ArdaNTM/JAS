/** A confirmed, new acoustic turn can retire only its own still-silent predecessor. */
export const REPLACE_WAITING_VOICE_TURN = "aura:replace-waiting-voice-turn";

export type WaitingVoiceTurn = {
  replyId: string;
  sessionId: string;
  userId: string;
};

export function replaceWaitingVoiceTurn(
  scope: WaitingVoiceTurn,
  target: EventTarget = window,
): boolean {
  const request = new CustomEvent(REPLACE_WAITING_VOICE_TURN, {
    detail: { replyId: scope.replyId, sessionId: scope.sessionId },
    cancelable: true,
  });
  // Only a live Bridge consuming exactly this active reply can acknowledge.
  return target.dispatchEvent(request) === false;
}

export function acceptsReplacementVoiceTurn(
  event: Event,
  scope: { replyId: string; sessionId: string } | undefined,
  state: { cancelled: boolean; speechDispatched: boolean; finished: boolean },
): boolean {
  if (!scope || state.cancelled || state.speechDispatched || state.finished || !event.cancelable) return false;
  const detail = (event as CustomEvent<unknown>).detail;
  if (typeof detail !== "object" || detail === null
      || !("replyId" in detail) || !("sessionId" in detail)) return false;
  return detail.replyId === scope.replyId && detail.sessionId === scope.sessionId;
}
