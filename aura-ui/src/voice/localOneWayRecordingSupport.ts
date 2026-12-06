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
function findLocalRecordingSupport(scope: LocalRecordingScope, types: readonly string[]) {
  const mediaDevices = scope.navigator?.mediaDevices;
  const Recorder = scope.MediaRecorder;
  if (typeof mediaDevices?.getUserMedia !== "function" || typeof Recorder !== "function"
    || typeof Recorder.isTypeSupported !== "function") return null;
  const mimeType = types.find(type => {
    try { return Recorder.isTypeSupported(type); } catch { return false; }
  });
  return mimeType ? { mediaDevices, Recorder, mimeType } : null;
}

export function localOneWayRecordingSupport(scope: LocalRecordingScope = globalThis) {
  return findLocalRecordingSupport(scope, RECORDING_TYPES);
}

// Do not add MP4 to the existing incremental path: whole-clip support alone
// does not prove that arbitrary MediaRecorder fragments are decodable.
const CONTINUOUS_RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"] as const;

export const CONTINUOUS_RECORDING_UNAVAILABLE_TR =
  "Bu ortam sürekli dinleme için uyumlu bir yerel kayıt biçimi sunmuyor. Komutunu yazarak devam edebilirsin.";
export const CONTINUOUS_RECORDING_MISMATCH_TR =
  "Mikrofon beklenmeyen bir kayıt biçimi verdi. Sürekli dinleme durdu, uyumsuz ses gönderilmedi. Yeniden deneyebilir veya yazabilirsin.";

export function localContinuousRecordingSupport(scope: LocalRecordingScope = globalThis) {
  return findLocalRecordingSupport(scope, CONTINUOUS_RECORDING_TYPES);
}
