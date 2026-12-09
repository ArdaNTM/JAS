import type { PendingVoiceClipRetirement } from "./replyAudioDelivery";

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

/** All issued clips are checked before any of them is changed. An HTTP
 * ACK is not playback: it can allow several still-unheard clips to queue.
 * Only the latest issued clip can still own the serial Core synthesis slot. */
export function createSilentVoiceRetirement() {
  const clips: PendingVoiceClipRetirement[] = [];
  let sealed = false;
  return {
    add(clip: PendingVoiceClipRetirement) {
      if (sealed) return;
      if (clips.length === 32) { sealed = true; clips.length = 0; return; }
      clips.push(clip);
    },
    hasClips() { return !sealed && clips.length > 0; },
    retire() {
      if (sealed || !clips.length || !clips.every(clip => clip.canRetire())) return false;
      sealed = true;
      for (let i = 0; i < clips.length; i++) clips[i].retire(i === clips.length - 1);
      clips.length = 0;
      return true;
    },
  };
}
