/** Only an explicit stop of this recording may hand its bytes to local recognition. */
export function createOneWayCaptureGate<Recorder>() {
  let owner: object | null = null;
  return {
    invalidate() { owner = null; },
    begin() {
      if (owner) return null;
      const marker = {};
      owner = marker;
      let recorder: Recorder | null = null;
      let requested = false;
      const current = () => owner === marker;
      return {
        current,
        attach(value: Recorder) {
          if (!current() || recorder !== null) return false;
          recorder = value;
          return true;
        },
        requestStop(value: Recorder) {
          if (!current() || recorder !== value || requested) return false;
          requested = true;
          return true;
        },
        takeStop(value: Recorder) {
          if (!current() || recorder !== value || !requested) return false;
          recorder = null;
          return true;
        },
        finish() { if (current()) owner = null; },
      };
    },
  };
}
