/** Mute is a playback control, not a microphone/session permission. */
export function createVoiceOutputGate() {
  let enabled = true;
  let waitingForDispatch = false;
  return {
    enabled: () => enabled,
    acceptsAudio: () => enabled && !waitingForDispatch,
    setEnabled(next: boolean) {
      if (enabled === next) return false;
      enabled = next;
      if (!next) waitingForDispatch = true;
      return true;
    },
    dispatch() {
      if (!enabled) return false;
      waitingForDispatch = false;
      return true;
    },
  };
}
