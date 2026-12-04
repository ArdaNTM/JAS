import { useEffect, useRef, useState } from "react";
import { allowLocalSceneCamera, createSceneCameraSession, type CameraPreviewState } from "../spatial/sceneCameraSession";

export default function SceneCameraPreview() {
  const [state, setState] = useState<CameraPreviewState>("off");
  const ref = useRef<HTMLVideoElement>(null);
  const lifecycle = useRef<ReturnType<typeof createSceneCameraSession> | null>(null);
  const local = allowLocalSceneCamera(window.location.origin, window.top === window, window.isSecureContext)
    && typeof navigator.mediaDevices?.getUserMedia === "function";
  useEffect(() => {
    if (!local) return;
    let mounted = true;
    const element = ref.current;
    const controller = createSceneCameraSession({
      allowed: () => mounted && document.visibilityState === "visible",
      request: constraints => navigator.mediaDevices.getUserMedia(constraints),
      publish: (next, stream) => {
        if (element) element.srcObject = stream;
        if (mounted) setState(next);
      },
    });
    lifecycle.current = controller;
    const hide = () => { if (document.visibilityState !== "visible") controller.stop(); };
    const leave = () => controller.stop();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    return () => {
      mounted = false;
      lifecycle.current = null;
      controller.stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
    };
  }, [local]);

  if (!local) return <p className="p-2 text-xs">Kamera önizlemesi yalnızca güvenli yerel AURA oturumunda kullanılabilir.</p>;
  const busy = state === "live" || state === "requesting";
  return <section aria-label="Yerel 3B kamera önizlemesi" className="space-y-2 p-2 text-xs">
    <p>Yalnızca canlı görüntü. Ses, kayıt, el takibi veya kimlik doğrulama yok.</p>
    <p role="status">{state === "live" ? "Kamera açık" : state === "requesting" ? "Kamera izni bekleniyor"
      : state === "unavailable" ? "Kamera açılamadı. İzni ve cihazı kontrol et." : "Kamera kapalı"}</p>
    <button className="astral-pill" type="button" onClick={() => {
      if (busy) lifecycle.current?.stop();
      else void lifecycle.current?.start();
    }}>{busy ? "Kamerayı durdur" : "Yerel kamerayı aç"}</button>
    <video ref={ref} onError={() => lifecycle.current?.stop("unavailable")} muted autoPlay playsInline disablePictureInPicture aria-label="Yerel kamera görüntüsü"
      className="max-h-40 max-w-full" hidden={state !== "live"} />
  </section>;
}
