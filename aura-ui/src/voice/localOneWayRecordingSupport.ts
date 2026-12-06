export const LOCAL_ONE_WAY_RECORDING_UNAVAILABLE =
  "Yerel mikrofon kaydı bu ortamda desteklenmiyor. Ses tarayıcı hizmetine gönderilmez; metin yazabilirsin.";

type LocalRecordingScope = {
  navigator?: { mediaDevices?: Pick<MediaDevices, "getUserMedia"> };
  MediaRecorder?: typeof MediaRecorder;
};

/** Keep one-way recognition on AURA Core; a browser recognizer is not proof of local processing. */
export function localOneWayRecordingSupport(scope: LocalRecordingScope = globalThis) {
  const mediaDevices = scope.navigator?.mediaDevices;
  const Recorder = scope.MediaRecorder;
  return typeof mediaDevices?.getUserMedia === "function" && typeof Recorder === "function"
    && typeof Recorder.isTypeSupported === "function" ? { mediaDevices, Recorder } : null;
}
