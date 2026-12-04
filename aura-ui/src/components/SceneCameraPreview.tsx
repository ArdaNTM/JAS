import { readSelectedLocalPng } from "../api/client";
import { allowSceneCameraOcr, readSceneCameraFrame } from "../spatial/sceneCameraOcr";
import { useEffect, useRef, useState } from "react";
import { allowLocalSceneCamera, createSceneCameraSession, type CameraPreviewState } from "../spatial/sceneCameraSession";

export default function SceneCameraPreview() {
  const [state, setState] = useState<CameraPreviewState>("off");
  const [reading, setReading] = useState(false);
  const [ocrMessage, setOcrMessage] = useState("");
  const [ocrText, setOcrText] = useState("");
  const [language, setLanguage] = useState<"eng" | "tur" | "eng+tur">("tur");
  const pendingOcr = useRef<AbortController | null>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const lifecycle = useRef<ReturnType<typeof createSceneCameraSession> | null>(null);
  const local = allowLocalSceneCamera(window.location.origin, window.top === window, window.isSecureContext)
    && typeof navigator.mediaDevices?.getUserMedia === "function";
  const localOcr = allowSceneCameraOcr(window.location, window.top === window, window.isSecureContext);
  function cancelOcr() {
    pendingOcr.current?.abort();
    pendingOcr.current = null;
  }
  useEffect(() => {
    if (!local) return;
    let mounted = true;
    const element = ref.current;
    const controller = createSceneCameraSession({
      allowed: () => mounted && document.visibilityState === "visible",
      request: constraints => navigator.mediaDevices.getUserMedia(constraints),
      publish: (next, stream) => {
        if (element) element.srcObject = stream;
        if (next !== "live") cancelOcr();
        if (mounted) {
          setState(next);
          if (next !== "live") {
            setReading(false);
            setOcrMessage("");
            setOcrText("");
          }
        }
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

  async function readFrame() {
    const video = ref.current;
    if (!video || !localOcr || state !== "live" || document.visibilityState !== "visible"
        || !video.srcObject || pendingOcr.current) return;
    const job = new AbortController();
    pendingOcr.current = job;
    setReading(true);
    setOcrText("");
    setOcrMessage("");
    try {
      const result = await readSelectedLocalPng({
        image_base64: readSceneCameraFrame(video), language, confirmed: true,
      }, job.signal);
      if (pendingOcr.current !== job || job.signal.aborted) return;
      setOcrText(result.text);
      setOcrMessage(result.text ? "Yerel OCR sonucu. Metin komut olarak çalıştırılmaz." : "Metin bulunamadı.");
    } catch (error) {
      if (pendingOcr.current !== job || job.signal.aborted) return;
      setOcrMessage(error instanceof Error ? error.message : "Yerel OCR kullanılamıyor.");
    } finally {
      if (pendingOcr.current === job) {
        pendingOcr.current = null;
        setReading(false);
      }
    }
  }

  if (!local) return <p className="p-2 text-xs">Kamera önizlemesi yalnızca güvenli yerel AURA oturumunda kullanılabilir.</p>;
  const busy = state === "live" || state === "requesting";
  return <section aria-label="Yerel 3B kamera önizlemesi" className="space-y-2 p-2 text-xs">
    <p>Ses veya kayıt yok. El takibi ve kimlik doğrulama bu panelde çalışmaz.</p>
    <p role="status">{state === "live" ? "Kamera açık" : state === "requesting" ? "Kamera izni bekleniyor"
      : state === "unavailable" ? "Kamera açılamadı. İzni ve cihazı kontrol et." : "Kamera kapalı"}</p>
    <button className="astral-pill" type="button" onClick={() => {
      if (busy) lifecycle.current?.stop();
      else void lifecycle.current?.start();
    }}>{busy ? "Kamerayı durdur" : "Yerel kamerayı aç"}</button>
    <video ref={ref} onError={() => lifecycle.current?.stop("unavailable")} muted autoPlay playsInline disablePictureInPicture aria-label="Yerel kamera görüntüsü"
      className="max-h-40 max-w-full" hidden={state !== "live"} />
    {localOcr && state === "live" && <>
      <label className="block">Metin okuma dili <select disabled={reading} value={language}
        onChange={event => {
          const value = event.currentTarget.value;
          if (value === "eng" || value === "tur" || value === "eng+tur") setLanguage(value);
        }}>
        <option value="tur">Türkçe</option><option value="eng">İngilizce</option>
        <option value="eng+tur">Türkçe ve İngilizce</option>
      </select></label>
      <button className="astral-pill" type="button" disabled={reading} onClick={() => void readFrame()}>
        {reading ? "Yerelde okunuyor…" : "Bu karedeki metni yerelde oku"}
      </button>
      {ocrMessage && <p role="status">{ocrMessage}</p>}
      {ocrText && <p className="whitespace-pre-wrap break-words">{ocrText}</p>}
    </>}
  </section>;
}
