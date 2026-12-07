import { readSelectedLocalPng } from "../api/client";
import { allowSceneCameraOcr, readSceneCameraFrame } from "../spatial/sceneCameraOcr";
import { useEffect, useRef, useState } from "react";
import { openLocalHandInference } from "../spatial/localHandInference";
import { createOfflineSceneHandSession } from "../spatial/offlineSceneHandSession";
import { createLiveSceneGrab, createLiveSceneZoom, createGestureFrameSampler, SCENE_GRAB_SENSITIVITIES, type SceneGrabSensitivity, type LiveHandProgress, type LocalRgbFrame, type SceneHandCursor } from "../spatial/liveSceneHand";
import { createSceneHandCadence } from "../spatial/sceneHandCadence";
import { createSceneMediaContinuity } from "../spatial/sceneMediaContinuity";
import { hasFreshSceneFrame, waitForFreshSceneFrame } from "../spatial/sceneFreshVideoFrame";
import { SCENE_HAND_STALE_MS } from "../spatial/sceneDetectorSession";
import { createSceneHandOutcomeWindow, type SceneHandContinuityReset } from "../spatial/sceneHandOutcomeWindow";
import { createSceneHandInputFence } from "../spatial/sceneInputOwnership";
import { SceneHandSourceTiming } from "./SceneHandSourceTiming";
import { createSceneHandTiming } from "../spatial/sceneHandTiming";
import type { HandPreview } from "../spatial/sceneHandPreview";

import { allowLocalSceneCamera, createSceneCameraSession, type CameraPreviewState } from "../spatial/sceneCameraSession";

const gestureProgress = {
  grab: {
    waiting: "Kamera karesi bekleniyor.",
    pointer: "Sahne yeniden el kontrolüne açık olduğunda takip yeni kamera kareleriyle devam eder.",
    searching: "Tek bir el algılanmadı. Elin tamamen karede olsun.",
    hand: "El algılandı. Başparmağınla işaret parmağını birleştirip kısa süre sabit tut.",
    holding: "Tutma algılandı. Parmaklarını ayırmadan elini yana kaydır.",
    action: "Modele döndürme hareketi gönderildi.",
    slow: "El takibi bu karede çok yavaş kaldı; sahneye hareket gönderilmedi.",
  },
  zoom: {
    waiting: "Kamera karesi bekleniyor.",
    pointer: "Sahne yeniden el kontrolüne açık olduğunda takip yeni kamera kareleriyle devam eder.",
    searching: "İki el uygun konumda algılanmadı. İki elin de tamamen karede olsun.",
    hand: "İki el algılandı. Başlangıç mesafesi için ellerini kısa süre sabit tut.",
    holding: "Yakınlaştırma hazır. Ellerini birbirine yaklaştır veya uzaklaştır.",
    action: "Modele yakınlaştırma hareketi gönderildi.",
    slow: "El takibi bu karede çok yavaş kaldı; sahneye hareket gönderilmedi.",
  },
};

export default function SceneCameraPreview({ onGesture, onZoom, onCursor, onGestureReset, handInputEpoch }: {
  handInputEpoch: { readonly current: () => object | null };
  onGesture?: (change: HandPreview) => void;
  onGestureReset?: () => void;
  onCursor?: (position: SceneHandCursor | null) => void;
  onZoom?: (cameraDelta: number) => void;
}) {
  const [state, setState] = useState<CameraPreviewState>("off");
  const [reading, setReading] = useState(false);
  const [ocrMessage, setOcrMessage] = useState("");
  const [ocrText, setOcrText] = useState("");
  const [language, setLanguage] = useState<"eng" | "tur" | "eng+tur">("tur");
  const pendingOcr = useRef<AbortController | null>(null);
  const tracking = useRef<AbortController | null>(null);
  const [gesture, setGesture] = useState<"off" | "starting" | "live" | "unavailable">("off");
  const [progress, setProgress] = useState<LiveHandProgress | "waiting" | "slow" | "pointer">("waiting");
  const [timing, setTiming] = useState<(ReturnType<ReturnType<typeof createSceneHandTiming>["snapshot"]> & { targetIntervalMs: number; activeResets: Record<SceneHandContinuityReset, number>; outcomes: ReturnType<ReturnType<typeof createSceneHandOutcomeWindow>["snapshot"]> }) | null>(null);
  const [mirrored, setMirrored] = useState(false);
  const [gestureMode, setGestureMode] = useState<"grab" | "zoom">("grab");
  const [sensitivity, setSensitivity] = useState<SceneGrabSensitivity>("standard");
  const callback = useRef(onGesture);
  const zoomCallback = useRef(onZoom);
  const cursorCallback = useRef(onCursor);
  const resetCallback = useRef(onGestureReset);
  useEffect(() => { callback.current = onGesture; zoomCallback.current = onZoom; cursorCallback.current = onCursor; resetCallback.current = onGestureReset; }, [onGesture, onZoom, onCursor, onGestureReset]);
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
        if (next !== "live") stopTracking();
        if (mounted) {
          setState(next);
          if (next !== "live") {
            setReading(false);
            setGesture("off");
            setTiming(null);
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

  function stopTracking() {
    tracking.current?.abort();
    tracking.current = null;
  }

  async function startTracking() {
    const video = ref.current;
    const stream = video?.srcObject;
    const track = stream && "getVideoTracks" in stream ? stream.getVideoTracks()[0] : undefined;
    const actionAvailable = () => gestureMode === "zoom" ? !!zoomCallback.current : !!callback.current;
    if (!video || !track || track.readyState !== "live" || !localOcr || state !== "live" || tracking.current || !actionAvailable()) return;
    const job = new AbortController();
    tracking.current = job;
    setTiming(null);
    setGesture("starting");
    setProgress("waiting");
    const allowed = () => tracking.current === job && !job.signal.aborted &&
      video.srcObject === stream && document.visibilityState === "visible" && actionAvailable();
    const worker = await openLocalHandInference(job.signal);
    if (!allowed()) { worker?.close(); return; }
    if (!worker) { stopTracking(); setGesture("unavailable"); return; }

    let stale: ReturnType<typeof setTimeout>;
    const control = gestureMode === "zoom"
      ? createLiveSceneZoom(delta => { if (allowed()) zoomCallback.current?.(delta); })
      : createLiveSceneGrab(change => {
        if (allowed()) callback.current?.(change);
      }, cursor => {
        if (!cursor?.grabbed) resetCallback.current?.();
        cursorCallback.current?.(cursor);
      }, mirrored, sensitivity);
    const outcomes = createSceneHandOutcomeWindow();
    const statistics = createSceneHandTiming();
    let lastFrameTime = -1;
    let lastInputFocus = -1;
    const inputFence = createSceneHandInputFence(() => handInputEpoch.current(), (previous, current) => {
      // The ownership epoch can change twice between samples. A frame already
      // on screen when we notice that transition cannot prove post-return capture.
      if (previous && current && lastInputFocus === focusEpoch && Number.isFinite(video.currentTime)) {
        lastFrameTime = video.currentTime;
      }
      interruptTracking("pointer");
      setProgress("waiting");
    });
    let pointerPaused = false;
    function syncInputEpoch() {
      const current = inputFence.sync();
      lastInputFocus = focusEpoch;
      if (!current) {
        pointerPaused = true;
        setProgress("pointer");
      } else if (pointerPaused) {
        pointerPaused = false;
        setProgress("waiting");
      }
      return current;
    }
    function interruptTracking(reason: SceneHandContinuityReset) {
      clearTimeout(stale);
      outcomes.breakContinuity(reason);
      if (reason === "pointer") statistics.breakInputIntervals();
      control.reset();
    }
    const media = createSceneMediaContinuity();
    let sampledFocus = -1;
    let sourceEpoch = 0;
    let sampledSource = -1;
    let sourcePaused = false;
    let consumedSample = false;
    const mayUseResult = () => focused && sampledFocus === focusEpoch && sampledSource === sourceEpoch && inputFence.mayDeliver();
    function pauseSource() {
      if (video && Number.isFinite(video.currentTime) && video.currentTime >= 0) lastFrameTime = video.currentTime;
      if (sourcePaused) return;
      sourcePaused = true;
      sourceEpoch++;
      statistics.sourceUnavailable();
      interruptTracking("source");
      setProgress("waiting");
    }
    let trackWasPaused = false;
    function trackHasData() {
      if (track.readyState !== "live" || track.muted || !track.enabled) {
        trackWasPaused = true;
        pauseSource();
        return false;
      }
      if (trackWasPaused) {
        // The image on the video element can still belong to the outage.
        // Set the recovery baseline even if no unmute event reached this loop.
        trackWasPaused = false;
        pauseSource();
      }
      return true;
    }
    function onSourceWait() { if (focused && allowed()) pauseSource(); }
    function onTrackPaused() {
      if (!focused || !allowed()) return;
      trackWasPaused = true;
      pauseSource();
    }
    function onTrackResumed() { if (focused && allowed()) trackHasData(); }
    const detector = createOfflineSceneHandSession<LocalRgbFrame>({
      allowed, cadence: "adaptive-local", detect: frame => worker.detect(frame),
      publish: (hands, delivery) => {
        if (!focused || sampledFocus !== focusEpoch) return;
        syncInputEpoch();
        if (!mayUseResult()) return;
        if (delivery !== "sample") {
          interruptTracking(delivery);
          setProgress("waiting");
          return;
        }
        // The stream can resize or rewind while inference is waiting on the worker.
        // Old landmarks must not extend an existing grab into the new frame space.
        const continuity = media.observe(video);
        if (!trackHasData()) return;
        if (video.readyState < 2 || continuity === "invalid") { pauseSource(); return; }
        if (continuity === "changed") {
          lastFrameTime = video.currentTime;
          interruptTracking("source");
          setProgress("waiting");
          return;
        }
        const outcome = control.consume(hands);
        consumedSample = true;
        outcomes.observe(outcome);
        setProgress(outcome);
        clearTimeout(stale);
        if (outcome !== "searching") stale = setTimeout(() => {
          if (!allowed() || !mayUseResult()) return;
          interruptTracking("timeout");
          setProgress("waiting");
        }, SCENE_HAND_STALE_MS);
      },
      onSlowFrame: () => { if (mayUseResult()) setProgress("slow"); },
    });
    const sampler = createGestureFrameSampler();
    let timer: ReturnType<typeof setTimeout>;
    let cancelFrameWait: (() => void) | undefined;
    let sampling = false;
    let focused = document.hasFocus();
    let focusEpoch = 0;
    function clearWake() {
      clearTimeout(timer);
      cancelFrameWait?.();
      cancelFrameWait = undefined;
    }
    function onBlur() {
      if (!focused) return;
      focused = false;
      focusEpoch++;
      clearWake();
      interruptTracking("pointer");
      setProgress("pointer");
    }
    function onFocus() {
      if (focused || !allowed()) return;
      focused = true;
      focusEpoch++;
      // The image already on the camera element may predate the focus event.
      lastFrameTime = video!.currentTime;
      setProgress("waiting");
      if (!sampling) scheduleTick(cadence.intervalMs());
    }
    job.signal.addEventListener("abort", () => {
      detector.stop(); clearWake(); clearTimeout(stale); resetCallback.current?.(); control.reset(); sampler.close();
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      video.removeEventListener("waiting", onSourceWait);
      video.removeEventListener("emptied", onSourceWait);
      track.removeEventListener("mute", onTrackPaused);
      track.removeEventListener("unmute", onTrackResumed);
    }, { once: true });
    if (!detector.start()) { stopTracking(); setGesture("unavailable"); return; }
    setGesture("live");

    const cadence = createSceneHandCadence();
    let lastSnapshot = performance.now();
    function scheduleTick(delay: number) {
      const scheduledFocus = focusEpoch;
      timer = setTimeout(() => { if (scheduledFocus === focusEpoch) void tick(); }, delay);
    }
    async function tick() {
      if (!focused || sampling || !allowed() || !video || !worker) return;
      sampling = true;
      const atFocus = focusEpoch;
      const sampledAt = performance.now();
      const captureEpoch = syncInputEpoch();
      const sourceHasData = trackHasData();
      const duplicate = video.currentTime === lastFrameTime;
      const continuity = media.observe(video);
      try {
        if (continuity === "changed") {
          interruptTracking("source");
          setProgress("waiting");
        }
        if (!sourceHasData || continuity === "invalid" || video.readyState < 2) {
          pauseSource();
        } else if (!captureEpoch) {
          // Do not sample pixels while direct input owns the scene. Require a later video frame.
          lastFrameTime = video.currentTime;
        } else if (!duplicate) {
          const frame = sampler.sample(video);
          if (frame) {
            lastFrameTime = video.currentTime;
            sourcePaused = false;
            sampledSource = sourceEpoch;
            statistics.sourceSample(sampledAt, lastFrameTime);
            inputFence.recordCapture(captureEpoch);
            const preparedAt = performance.now();
            sampledFocus = atFocus;
            consumedSample = false;
            const detected = await detector.submit(frame, Math.round(sampledAt), sampledAt);
            // Count only frames received by the foreground scene, not detector-only results.
            const accepted = detected && consumedSample;
            const completedAt = performance.now();
            statistics.observe(sampledAt, preparedAt, completedAt, accepted);
            cadence.observe(completedAt - sampledAt, accepted);
          } else { pauseSource(); }
        } else { statistics.duplicate(); }
      } catch {
        if (allowed()) { stopTracking(); setGesture("unavailable"); }
        return;
      } finally {
        sampling = false;
      }
      if (!allowed()) return;
      if (!worker.active()) { stopTracking(); setGesture("unavailable"); return; }
      if (!focused) return;
      if (atFocus !== focusEpoch) { scheduleTick(cadence.intervalMs()); return; }
      const now = performance.now();
      if (now - lastSnapshot >= 1000) {
        setTiming({ ...statistics.snapshot(), targetIntervalMs: cadence.intervalMs(), outcomes: outcomes.snapshot(), activeResets: outcomes.activeResetCounts() });
        lastSnapshot = now;
      }
      const remaining = cadence.delayAfter(now - sampledAt);
      if (duplicate) {
        const baseline = { currentTime: lastFrameTime, videoWidth: video.videoWidth, videoHeight: video.videoHeight };
        cancelFrameWait = waitForFreshSceneFrame(video, remaining, () => {
          cancelFrameWait = undefined;
          void tick();
        }, undefined, () => hasFreshSceneFrame(video, baseline));
      } else {
        scheduleTick(remaining);
      }
    }
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    video.addEventListener("waiting", onSourceWait);
    video.addEventListener("emptied", onSourceWait);
    track.addEventListener("mute", onTrackPaused);
    track.addEventListener("unmute", onTrackResumed);
    if (focused) scheduleTick(cadence.intervalMs());
    else setProgress("pointer");
  }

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
    <p>Ses veya kayıt yok. El kontrolü ayrıca açılır ve yalnız bu sahneyi etkiler. Kimlik doğrulamaz.</p>
    <p role="status">{state === "live" ? "Kamera açık" : state === "requesting" ? "Kamera izni bekleniyor"
      : state === "unavailable" ? "Kamera açılamadı. İzni ve cihazı kontrol et." : "Kamera kapalı"}</p>
    <button className="astral-pill" type="button" onClick={() => {
      if (busy) lifecycle.current?.stop();
      else void lifecycle.current?.start();
    }}>{busy ? "Kamerayı durdur" : "Yerel kamerayı aç"}</button>
    <video ref={ref} onError={() => lifecycle.current?.stop("unavailable")} muted autoPlay playsInline disablePictureInPicture aria-label="Yerel kamera görüntüsü"
      className="max-h-40 max-w-full" style={mirrored ? { transform: "scaleX(-1)" } : undefined} hidden={state !== "live"} />
    {localOcr && state === "live" && onGesture && <>
      <label className="block">
        <input type="checkbox" checked={mirrored} disabled={gesture === "starting" || gesture === "live"}
          onChange={event => { if (!tracking.current) setMirrored(event.currentTarget.checked); }} />
        {" "}Ayna görünümü
      </label>
      <p>Tek el imleci ve yatay sürükleme önizlemeyle aynı yönde olur. Ayarı değiştirmek için el kontrolünü durdur; OCR görüntüsü aynalanmaz.</p>
      {onZoom && <label className="block">El kontrolü modu
        <select className="ml-2" value={gestureMode} disabled={gesture === "starting" || gesture === "live"}
          onChange={event => {
            const value = event.currentTarget.value;
            if (value === "grab" || value === "zoom") setGestureMode(value);
          }}>
          <option value="grab">Tek elle seç ve döndür</option>
          <option value="zoom">İki elle yakınlaştır</option>
        </select>
      </label>}
      {gestureMode === "grab" && <label className="block">Tek el döndürme ayarı
        <select className="ml-2" value={sensitivity} disabled={gesture === "starting" || gesture === "live"}
          onChange={event => {
            const value = SCENE_GRAB_SENSITIVITIES.find(option => option === event.currentTarget.value);
            if (value && !tracking.current) setSensitivity(value);
          }}>
          <option value="precise">İnce · aynı harekette daha az dönüş</option>
          <option value="standard">Normal</option>
          <option value="wide">Geniş · aynı harekette daha çok dönüş</option>
        </select>
      </label>}
      <button className="astral-pill" type="button" onClick={() => {
        if (tracking.current) { stopTracking(); setGesture("off"); setTiming(null); }
        else void startTracking();
      }}>{gesture === "starting" || gesture === "live" ? "El kontrolünü durdur" : "El kontrolünü başlat"}</button>
      {gesture !== "off" && <p role="status">{gesture === "starting" ? "Yerel el modeli başlatılıyor."
        : gesture === "live" ? gestureProgress[gestureMode][progress]
        : "Yerel el modeli kullanılamıyor. Kamera önizlemesi etkilenmedi."}</p>}
      {gesture === "live" && <details>
        <summary>El takibi zamanlaması (yerel)</summary>
        <p>Bu değerler kamera örneğinden takip sonucuna kadardır; ekran gecikmesi veya FPS değildir.</p>
        {timing ? <dl>
          <div><dt>Sonuç süresi (ortanca / p95)</dt><dd>{timing.p50Ms ?? "—"} / {timing.p95Ms ?? "—"} ms</dd></div>
          <div><dt>Kare hazırlama (p95)</dt><dd>{timing.prepareP95Ms ?? "—"} ms</dd></div>
          <div><dt>Yerel takip ve sonuç işleme (p95)</dt><dd>{timing.processP95Ms ?? "—"} ms</dd></div>
          <div><dt>Hedef örnekleme aralığı</dt><dd>{timing.targetIntervalMs} ms</dd></div>
          <SceneHandSourceTiming source={timing.source} />
          <div><dt>Sonuç aralığı (p95)</dt><dd>{timing.gapP95Ms ?? "—"} ms</dd></div>
          <div><dt>İşlenen / reddedilen / tekrar kare</dt><dd>{timing.accepted} / {timing.rejected} / {timing.duplicates}</dd></div>
          <div><dt>Uygun el bulunan işlenmiş kare</dt><dd>{timing.outcomes.usable} / {timing.outcomes.frames}</dd></div>
          <div><dt>Tutma / yakınlaştırma hazır kareleri (hareket gönderen dahil)</dt><dd>{timing.outcomes.active} ({timing.outcomes.movement})</dd></div>
          <div><dt>Aktif kontrolden uygun el bulunamadığı kareye geçiş</dt><dd>{timing.outcomes.interrupted}</dd></div>
          <div><dt>Aktif kontrolü sıfırlayan kesintiler (oturum)</dt><dd>
            Kareler arası bekleme: {timing.activeResets.gap} · Yavaş sonuç: {timing.activeResets.slow} ·
            Kamera karesi alınamadı veya kaynak değişti: {timing.activeResets.source} · Yeni sonuç zamanında gelmedi: {timing.activeResets.timeout} ·
            Takip hatası: {timing.activeResets.failure} · Sahne kontrolü kesintisi: {timing.activeResets.pointer}
          </dd></div>
        </dl> : <p>Oturum ölçümü bekleniyor.</p>}
        <p>Yukarıdaki sonuç süreleri son 120 işlenmiş kareye, örnek aralıkları son 120 aralığa aittir. Aralıklar kameranın tamamını değil, izleme için seçilen kareleri kapsar. Uygun el bulunamayan kareye geçiş ve takip kesintileri ayrı sayılır. Aynı kontrol için yalnız ilk kesinti sayılır; parmaklarını normal ayırman kesinti değildir. Hedef aralık ölçülmüş kare aralığı değildir. Odak kaybı ve fareye verilen kontrol, el takibi aralıklarına katılmaz. Tekrar karede, destekleniyorsa, yeni kamera karesi beklenir. Oturum kapanınca silinir; görüntü veya el koordinatı kaydedilmez.</p>
      </details>}

    </>}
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
