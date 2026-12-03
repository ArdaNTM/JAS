import { useEffect, useRef, useState } from "react";
import { adjustPhoto, MAX_IMAGE_BYTES, readPhotoHeader, type PhotoAdjustments, type PhotoMode } from "../image/offlinePhoto";

const defaults: PhotoAdjustments = { mode: "original", brightness: 0, contrast: 0 };
const modes: Array<[PhotoMode, string]> = [
  ["original", "Doğal"], ["grayscale", "Gri ton"], ["warm", "Sıcak"], ["cool", "Soğuk"],
];

export default function OfflinePhotoStudio() {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [source, setSource] = useState<ImageData | null>(null);
  const [settings, setSettings] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    if (!source || !before.current) return;
    const canvas = before.current;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d")?.putImageData(source, 0, 0);
  }, [source]);

  useEffect(() => {
    const canvas = after.current;
    if (!source || !canvas) return;
    const frame = requestAnimationFrame(() => {
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const next = ctx.createImageData(source.width, source.height);
      next.data.set(adjustPhoto(source.data, settings));
      ctx.putImageData(next, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [source, settings]);

  function clear() {
    generation.current++;
    setSource(null);
    setBusy(false);
    setError("");
    setSettings(defaults);
  }

  async function load(file: File) {
    const token = ++generation.current;
    setError("");
    setBusy(true);
    try {
      if (file.size < 4 || file.size > MAX_IMAGE_BYTES) throw new Error("En fazla 12 MB boyutunda bir görsel seç.");
      const bytes = await file.arrayBuffer();
      if (token !== generation.current) return;
      const meta = readPhotoHeader(new Uint8Array(bytes));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: meta.mime }),
        { imageOrientation: "from-image" });
      try {
        if (token !== generation.current) return;
        // EXIF rotation can swap dimensions. Follow the actual decoded orientation.
        if (bitmap.width * bitmap.height !== meta.width * meta.height
          || Math.max(bitmap.width, bitmap.height) !== Math.max(meta.width, meta.height)) {
          throw new Error("Görsel boyutları doğrulanamadı.");
        }
        const sameOrientation = bitmap.width === meta.width;
        const canvas = document.createElement("canvas");
        canvas.width = sameOrientation ? meta.outputWidth : meta.outputHeight;
        canvas.height = sameOrientation ? meta.outputHeight : meta.outputWidth;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Görsel düzenleme tuvali bu cihazda açılamadı.");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        setSource(ctx.getImageData(0, 0, canvas.width, canvas.height));
        setSettings(defaults);
      } finally {
        bitmap.close();
      }
    } catch (reason) {
      if (token === generation.current) setError(reason instanceof Error
        && reason.name !== "InvalidStateError" ? reason.message : "Görsel okunamadı.");
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }

  function download() {
    const canvas = after.current;
    const token = generation.current;
    if (!canvas || !source) return;
    // Render current controls synchronously; do not export an earlier animation frame.
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    if (!context) { setError("Dışa aktarma hazırlanamadı."); return; }
    const frame = context.createImageData(source.width, source.height);
    frame.data.set(adjustPhoto(source.data, settings));
    context.putImageData(frame, 0, 0);
    canvas.toBlob((blob) => {
      if (token !== generation.current) return;
      if (!blob) { setError("PNG oluşturulamadı."); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = "aura-duzenlenmis-kopya.png";
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  const ctl = "rounded border border-cyan-800 px-3 py-2 text-cyan-200 disabled:opacity-50";
  return (
    <section aria-label="Yerel görüntü stüdyosu" className="space-y-4 rounded border border-cyan-900 p-4">
      <div>
        <h3 className="text-sm font-semibold text-cyan-200">Yerel görüntü stüdyosu</h3>
        <p className="mt-1 text-slate-400">PNG veya JPEG seç. Görsel bu cihazda kalır; AURA sunucusuna gönderilmez ve dosyan değişmez.</p>
      </div>
      <label className="block text-slate-300">
        Görsel seç <span className="text-slate-500">(en fazla 12 MB)</span>
        <input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" className="mt-2 block max-w-full"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void load(file);
          }} />
      </label>
      {busy && <p role="status" className="text-cyan-200">Görsel yerelde açılıyor…</p>}
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      {(source || busy) && <button className={ctl} type="button" onClick={clear}>Görseli kapat</button>}
      {source && <>
        <div className="grid gap-3 sm:grid-cols-2">
          <figure>
            <canvas ref={before} aria-label="Değiştirilmemiş önizleme" role="img" className="h-auto max-h-80 max-w-full rounded border border-cyan-950" />
            <figcaption className="mt-1 text-slate-300">Önce</figcaption>
          </figure>
          <figure>
            <canvas ref={after} aria-label="Düzenlenmiş önizleme" role="img" className="h-auto max-h-80 max-w-full rounded border border-cyan-950" />
            <figcaption className="mt-1 text-slate-300">Sonra · {source.width} × {source.height} piksel</figcaption>
          </figure>
        </div>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-cyan-200">Düzenleme araçları</legend>
          <label className="space-y-1">Renk tonu
            <select className="block w-full rounded border border-cyan-900 bg-slate-950 p-2" value={settings.mode}
              onChange={(e) => setSettings({ ...settings, mode: e.target.value as PhotoMode })}>
              {modes.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          {([["brightness", "Parlaklık"], ["contrast", "Kontrast"]] as const).map(([field, label]) => (
            <label key={field}>{label}: {settings[field]}
              <input className="block w-full" type="range" min={-100} max={100} value={settings[field]}
                onChange={(event) => setSettings({ ...settings, [field]: event.currentTarget.valueAsNumber })} />
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ctl} onClick={() => setSettings(defaults)}>Ayarları sıfırla</button>
          <button type="button" className={ctl} onClick={download} disabled={busy}>PNG kopyasını indir</button>
        </div>
      </>}
    </section>
  );
}
