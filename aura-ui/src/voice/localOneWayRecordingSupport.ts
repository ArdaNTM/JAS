export const LOCAL_ONE_WAY_RECORDING_UNAVAILABLE =
  "Bu ortamda AURA ile uyumlu yerel mikrofon kaydı yapılamıyor. Ses tarayıcı hizmetine gönderilmez; metin yazabilirsin.";

type LocalRecordingScope = {
  navigator?: { mediaDevices?: Pick<MediaDevices, "getUserMedia"> };
  MediaRecorder?: typeof MediaRecorder;
};

const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg", "audio/mp4"] as const;
const container = (value: string) => value.split(";", 1)[0].trim().toLowerCase();

export function localRecordingMime(requested: string, reported: string, chunks: readonly Blob[]) {
  const format = container(requested);
  return RECORDING_TYPES.some(type => container(type) === format)
    && (!reported || container(reported) === format)
    && chunks.every(chunk => !chunk.type || container(chunk.type) === format) ? format : null;
}

/** Keep one-way recognition on AURA Core; a browser recognizer is not proof of local processing. */
export function localOneWayRecordingSupport(scope: LocalRecordingScope = globalThis) {
  const mediaDevices = scope.navigator?.mediaDevices;
  const Recorder = scope.MediaRecorder;
  if (typeof mediaDevices?.getUserMedia !== "function" || typeof Recorder !== "function"
    || typeof Recorder.isTypeSupported !== "function") return null;
  const mimeType = RECORDING_TYPES.find(type => {
    try { return Recorder.isTypeSupported(type); } catch { return false; }
  });
  return mimeType ? { mediaDevices, Recorder, mimeType } : null;
}
