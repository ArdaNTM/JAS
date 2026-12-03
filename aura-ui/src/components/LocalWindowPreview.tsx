import { useEffect, useRef, useState } from "react";
import { captureWindowPreview } from "../vision/localWindowPreview";

export default function LocalWindowPreview() {
  const active = useRef<AbortController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<ImageData | null>(null);
  const [working, setWorking] = useState(false);
  const [consent, setConsent] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  useEffect(() => {
    if (frame && canvas.current) canvas.current.getContext("2d")?.putImageData(frame, 0, 0);
  }, [frame]);
  const supported = typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

  async function pickWindow() {
    if (!supported || active.current || !consent) return;
    const operation = new AbortController();
    active.current = operation;
    setWorking(true);
    setFrame(null);
    setProblem("");
    setConsent(false);
    try {
      // Call the browser picker in the explicit click gesture; no auto capture.
      const result = await captureWindowPreview(
        options => navigator.mediaDevices.getDisplayMedia(options), operation.signal,
      );
      if (!operation.signal.aborted) setFrame(result);
    } catch (error) {
      if (!operation.signal.aborted) {
        const denied = error instanceof DOMException;
        setProblem(denied ? "Pencere seçimi iptal edildi veya bu ortamda engellendi."
          : error instanceof Error ? error.message : "Pencere önizlemesi alınamadı.");
      }
    } finally {
      if (active.current === operation) {
        active.current = null;
        setWorking(false);
      }
    }
  }

  function cancelOrClear() {
    active.current?.abort();
    // Native picker cancellation may resolve later; don't start a second picker.
    setFrame(null);
    setProblem("");
    setConsent(false);
  }

  return <section aria-label="Yerel pencere önizlemesi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Pencereden tek kare</h3>
    <p className="text-sm text-slate-400">Seçtiğin uygulama penceresinden bir kare alır, paylaşımı hemen durdurur. Kamera, ses, model, ağ veya kalıcı kayıt kullanılmaz.</p>
    {!supported && <p role="status">Bu ortam pencere seçimini desteklemiyor. İstersen kendi kaydettiğin görseli Görüntü stüdyosunda yerelde açabilirsin.</p>}
    {supported && <>
      <label className="flex items-start gap-2 text-sm text-slate-300">
        <input type="checkbox" checked={consent} disabled={working} onChange={event => setConsent(event.currentTarget.checked)} />
        Yalnızca benim seçeceğim uygulama penceresinden tek kare alınmasına izin veriyorum.
      </label>
      <button type="button" className="astral-pill" disabled={!consent || working} onClick={() => void pickWindow()}>
        {working ? "Pencere seçimi bekleniyor…" : "Pencereyi seç ve tek kare al"}
      </button>
    </>}
    {(frame || working) && <button type="button" className="astral-pill" onClick={cancelOrClear}>
      {working ? "Önizlemeyi iptal et" : "Kareyi temizle"}
    </button>}
    {problem && <p role="alert" className="text-amber-300">{problem}</p>}
    {frame && <>
      <p role="status" className="text-xs text-slate-400">Tek kare yerelde hazır. Pencere paylaşımı kapatıldı.</p>
      <canvas ref={canvas} width={frame.width} height={frame.height} role="img"
        aria-label="Kullanıcının seçtiği pencerenin tek karesi" className="h-auto max-w-full rounded border border-cyan-950" />
    </>}
  </section>;
}
