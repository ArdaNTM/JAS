type SceneMediaFrame = Readonly<{ currentTime: number; videoWidth: number; videoHeight: number }>;

export function createSceneMediaContinuity() {
  let previous: SceneMediaFrame | null = null;
  return {
    observe({ currentTime, videoWidth, videoHeight }: SceneMediaFrame) {
      if (!Number.isFinite(currentTime) || currentTime < 0 ||
          !Number.isInteger(videoWidth) || !Number.isInteger(videoHeight) ||
          videoWidth < 16 || videoHeight < 16) {
        previous = null;
        return "invalid";
      }
      const discontinuity = previous !== null && (currentTime < previous.currentTime ||
        videoWidth !== previous.videoWidth || videoHeight !== previous.videoHeight);
      previous = { currentTime, videoWidth, videoHeight };
      // A stream renegotiation, seek, or camera clock reset cannot extend a
      // previous grab. The new observation can start reacquiring separately.
      return discontinuity ? "changed" : "continuous";
    },
  };
}
