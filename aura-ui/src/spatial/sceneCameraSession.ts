export type CameraPreviewState = "off" | "requesting" | "live" | "unavailable";

export function allowLocalSceneCamera(origin: string, topLevel: boolean, secure: boolean) {
  if (!topLevel || !secure) return false;
  try {
    const url = new URL(origin);
    return (url.protocol === "https:" || url.protocol === "http:")
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

export function createSceneCameraSession(options: {
  allowed: () => boolean;
  request: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  publish: (state: CameraPreviewState, stream: MediaStream | null) => void;
}) {
  let token = 0, pending = false;
  let live: MediaStream | null = null;
  let track: MediaStreamTrack | null = null;

  function stop(state: CameraPreviewState = "off") {
    token++;
    pending = false;
    track?.removeEventListener("ended", ended);
    live?.getTracks().forEach(item => item.stop());
    live = null;
    track = null;
    options.publish(state, null);
  }

  function ended() { stop(); }

  async function start() {
    if (pending || live || !options.allowed()) return;
    const generation = ++token;
    pending = true;
    options.publish("requesting", null);
    try {
      const stream = await options.request({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 20 } }, audio: false });
      const tracks = stream.getTracks();
      if (token !== generation || !options.allowed() || tracks.length !== 1
          || tracks[0].kind !== "video" || tracks[0].readyState !== "live") {
        tracks.forEach(item => item.stop());
        if (token === generation) stop(options.allowed() ? "unavailable" : "off");
        return;
      }
      pending = false;
      live = stream;
      track = tracks[0];
      track.addEventListener("ended", ended);
      options.publish("live", stream);
    } catch {
      if (token === generation) stop(options.allowed() ? "unavailable" : "off");
    }
  }

  return { start, stop };
}
