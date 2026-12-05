import { useEffect, useRef, useState } from "react";
import { readSelectedLocalPng } from "../api/client";
import { allowSceneCameraOcr } from "../spatial/sceneCameraOcr";
import { encodeLocalOcrRegion, inspectLocalOcrImage, localOcrRegion, previewOcrImageSize,
  INITIAL_OCR_REGION, OCR_REGION_PRESETS, type RegionEdges } from "../vision/localImageRegion";

const edgeLabels: Record<keyof RegionEdges, string> = { left: "Sol", top: "Üst", right: "Sağ", bottom: "Alt" };

export function OcrRegionPresetPicker({ size, edges, disabled, onSelect }: {
  size: { width: number; height: number };
  edges: RegionEdges;
  disabled: boolean;
  onSelect: (edges: RegionEdges) => void;
}) {
  return <fieldset disabled={disabled} className="space-y-2">
    <legend className="text-sm">Hızlı bölge seçimi</legend>
    <p className="text-xs">Bu düğmeler yalnız çerçeveyi ayarlar; metni okumaz.</p>
    <div className="flex flex-wrap gap-2">
      {OCR_REGION_PRESETS.map(preset => <button key={preset.id} type="button" className="astral-pill"
        disabled={!localOcrRegion(size, preset.edges)}
        aria-pressed={preset.edges.left === edges.left && preset.edges.top === edges.top
          && preset.edges.right === edges.right && preset.edges.bottom === edges.bottom}
        onClick={() => onSelect({ ...preset.edges })}>{preset.label}</button>)}
    </div>
  </fieldset>;
}

export default function LocalImageRegionOcr() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitmap = useRef<ImageBitmap | null>(null);
  const active = useRef<AbortController | null>(null);
  const [size, setSize] = useState<{width: number; height: number} | null>(null);
  const [edges, setEdges] = useState<RegionEdges>(INITIAL_OCR_REGION);
  const [confirmed, setConfirmed] = useState(false);
  const [language, setLanguage] = useState<"eng" | "tur" | "eng+tur">("tur");
  const [working, setWorking] = useState<"decode" | "ocr" | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const supported = typeof window !== "undefined" && typeof createImageBitmap === "function"
    && allowSceneCameraOcr(window.location, window.top === window, window.isSecureContext);

  function release() {
    active.current?.abort();
    active.current = null;
    bitmap.current?.close();
    bitmap.current = null;
  }

  function clear() {
    release();
    setSize(null);
    setEdges(INITIAL_OCR_REGION);
    setConfirmed(false);
    setWorking(null);
    setError("");
    setResult("");
  }

  useEffect(() => {
    const hide = () => { if (document.visibilityState !== "visible") clear(); };
    document.addEventListener("visibilitychange", hide);
    const panel = section.current?.closest("[role=tabpanel]");
    const observer = panel ? new MutationObserver(() => { if (panel.hasAttribute("hidden")) clear(); }) : null;
    if (observer && panel) observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", hide);
      release();
    };
  }, []);

  useEffect(() => {
    if (!size) return;
    const context = canvas.current?.getContext("2d", { alpha: false });
    if (!canvas.current || !context || !bitmap.current) return;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.current.width, canvas.current.height);
    context.drawImage(bitmap.current, 0, 0, canvas.current.width, canvas.current.height);
  }, [size]);

  async function pick(file: File) {
    if (!supported || document.visibilityState !== "visible") return;
    clear();
    const job = new AbortController();
    active.current = job;
    setWorking("decode");
    let decoded: ImageBitmap | null = null;
    try {
      const expected = await inspectLocalOcrImage(file);
      job.signal.throwIfAborted();
      decoded = await createImageBitmap(file, { imageOrientation: "none" });
      job.signal.throwIfAborted();
      if (decoded.width !== expected.width || decoded.height !== expected.height) throw new Error("PNG boyutu doğrulanamadı.");
      bitmap.current = decoded;
      decoded = null;
      setSize(expected);
    } catch (cause) {
      if (!job.signal.aborted) setError(cause instanceof Error ? cause.message : "PNG açılamadı.");
    } finally {
      decoded?.close();
      if (active.current === job) { active.current = null; setWorking(null); }
    }
  }

  async function readRegion() {
    const image = bitmap.current;
    if (!supported || !image || !confirmed || active.current || document.visibilityState !== "visible"
      || section.current?.closest("[role=tabpanel]")?.hasAttribute("hidden")) return;
    const job = new AbortController();
    active.current = job;
    setWorking("ocr");
    setConfirmed(false);
    setError("");
    setResult("");
    try {
      const evidence = await readSelectedLocalPng({
        image_base64: encodeLocalOcrRegion(image, edges), language, confirmed: true,
      }, job.signal);
      if (active.current === job) setResult(evidence.text || "Metin bulunamadı.");
    } catch (cause) {
      if (!job.signal.aborted) setError(cause instanceof Error ? cause.message : "Yerel OCR tamamlanamadı.");
    } finally {
      if (active.current === job) { active.current = null; setWorking(null); }
    }
  }

  const region = size && localOcrRegion(size, edges);
  const preview = size && previewOcrImageSize(size);
  return <section ref={section} aria-label="Seçilen görsel bölgesinden metin" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Görselin seçili bölgesinden metin</h3>
    <p className="text-sm text-slate-400">Orijinal PNG dosyası tarayıcıda kalır. Yalnız onayladığın çerçevenin pikselleri yerel AURA OCR’a gönderilir; çerçeve tüm görseli kapsıyorsa tüm pikseller okunur.</p>
    {!supported ? <p role="status">Bu panel yalnızca desteklenen AURA 127.0.0.1 oturumunda kullanılabilir.</p> :
      <label className="block text-xs">PNG dosyası seç
        <input type="file" accept="image/png" className="mt-1 block max-w-full" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void pick(file);
        }} />
      </label>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {working === "decode" && <p role="status">PNG yerelde açılıyor…</p>}
    {(size || working) && <button type="button" className="astral-pill" onClick={clear}>Görseli ve sonucu temizle</button>}
    {size && preview && <>
      <div className="relative inline-block max-w-full align-top">
        <canvas ref={canvas} width={preview.width} height={preview.height} className="block h-auto max-w-full"
          role="img" aria-label="Yerel PNG ve metin okunacak bölge" />
        {region && <span aria-hidden="true" className="pointer-events-none absolute border-2 border-cyan-400"
          style={{ left: 100 * region.x / size.width + "%", top: 100 * region.y / size.height + "%",
            width: 100 * region.width / size.width + "%", height: 100 * region.height / size.height + "%",
            boxShadow: "0 0 0 2px #0f172a" }} />}
      </div>
      <OcrRegionPresetPicker size={size} edges={edges} disabled={working !== null} onSelect={next => {
        if (active.current || !localOcrRegion(size, next)) return;
        setEdges(next);
        setConfirmed(false);
        setError("");
        setResult("");
      }} />
      <fieldset disabled={working !== null} className="space-y-2">
        <legend className="text-sm">Okunacak bölgenin kenarları</legend>
        {(Object.keys(edgeLabels) as Array<keyof RegionEdges>).map(edge => <label key={edge} className="block text-xs">
          {edgeLabels[edge]}: %{edges[edge]}
          <input type="range" min={0} max={100} value={edges[edge]} className="ml-2"
            onChange={event => {
              const value = Number(event.currentTarget.value);
              setEdges(previous => ({ ...previous, [edge]: value }));
              setConfirmed(false);
              setError("");
              setResult("");
            }} />
        </label>)}
      </fieldset>
      <p role="status" className="text-xs text-slate-400">
        {region ? "Seçim: " + region.width + " × " + region.height + " piksel." : "Bölgenin karşılıklı kenarları çakışmamalı."}
      </p>
      <label className="block text-xs">Metin dili <select value={language} disabled={working !== null} onChange={event => {
        const value = event.currentTarget.value;
        if (value === "eng" || value === "tur" || value === "eng+tur") { setLanguage(value); setConfirmed(false); setResult(""); }
      }}><option value="tur">Türkçe</option><option value="eng">İngilizce</option><option value="eng+tur">Türkçe ve İngilizce</option></select></label>
      <label className="block text-xs">
        <input type="checkbox" checked={confirmed} disabled={!region || working !== null}
          onChange={event => setConfirmed(event.currentTarget.checked)} />
        {" "}Çerçevedeki bölgenin yerel OCR ile okunmasını onaylıyorum.
      </label>
      <button type="button" className="astral-pill" disabled={!region || !confirmed || working !== null}
        onClick={() => void readRegion()}>{working === "ocr" ? "Bölge yerelde okunuyor…" : "Yalnız seçili bölgeyi yerelde oku"}</button>
      {result && <p role="status" className="whitespace-pre-wrap break-words">{result}</p>}
    </>}
  </section>;
}
