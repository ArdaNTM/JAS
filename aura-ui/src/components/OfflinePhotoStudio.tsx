import { useEffect, useRef, useState } from "react";
import { adjustPhoto, DEFAULT_SOFT_LIGHT, MAX_IMAGE_BYTES, readPhotoHeader, sampleNeutralBalance, type PhotoAdjustments, type PhotoMode } from "../image/offlinePhoto";

const defaults: PhotoAdjustments & { softLight: typeof DEFAULT_SOFT_LIGHT } = {
  mode: "original", brightness: 0, contrast: 0, softLight: DEFAULT_SOFT_LIGHT,
};
const modes: Array<[PhotoMode, string]> = [
  ["original", "Doğal"], ["grayscale", "Gri ton"], ["warm", "Sıcak"], ["cool", "Soğuk"],
];

export default function OfflinePhotoStudio() {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [source, setSource] = useState<ImageData | null>(null);
  const [settings, setSettings] = useState(defaults);
  const [sample, setSample] = useState({ x: "", y: "" });
  const [balanceNotice, setBalanceNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const renderedGeneration = generation.current;
  const canEditSource = () => renderedGeneration === generation.current && !busy;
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
      next.data.set(adjustPhoto(source.data, settings, source));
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
    setSample({ x: "", y: "" });
    setBalanceNotice("");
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
        setSample({ x: "", y: "" });
        setBalanceNotice("");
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

  function applyBalance() {
    if (!source || !canEditSource()) return;
    const gain = sample.x !== "" && sample.y !== ""
      ? sampleNeutralBalance(source.data, source, Number(sample.x), Number(sample.y)) : null;
    if (!gain) {
      setBalanceNotice("Geçerli örnek bulunamadı. Kenardan uzak, eşit ışık alan, saydam olmayan gri veya beyaz bir bölge seç.");
      return;
    }
    setSettings(current => ({ ...current, neutralBalance: gain }));
    setBalanceNotice(`Renk dengesi uygulandı: X ${sample.x}, Y ${sample.y}.`);
  }

  function resetBalance() {
    if (!canEditSource()) return;
    setSettings(current => ({ ...current, neutralBalance: undefined }));
    setBalanceNotice("");
  }

  function download() {
    const canvas = after.current;
    const token = renderedGeneration;
    if (!canvas || !source || !canEditSource()) return;
    // Render current controls synchronously; do not export an earlier animation frame.
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    if (!context) { setError("Dışa aktarma hazırlanamadı."); return; }
    const frame = context.createImageData(source.width, source.height);
    frame.data.set(adjustPhoto(source.data, settings, source));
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
            <canvas ref={before} aria-label="Değiştirilmemiş önizleme" role="img"
              className="h-auto max-h-80 max-w-full rounded border border-cyan-950"
              onClick={event => {
                if (!canEditSource()) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const x = Math.floor((event.clientX - rect.left) * source.width / rect.width);
                const y = Math.floor((event.clientY - rect.top) * source.height / rect.height);
                if (Number.isFinite(x) && Number.isFinite(y)) setSample({ x: String(x), y: String(y) });
              }} />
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
        <fieldset className="rounded border border-cyan-950 p-3" disabled={busy || source.width < 3 || source.height < 3}>
          <legend className="px-1 text-cyan-200">Örnekten renk dengesi</legend>
          <p>Özgün önizlemede gri veya beyaz olması gereken bir bölgeyi işaretle ya da piksel konumunu yaz. X ve Y sıfırdan başlar; 3 × 3 piksel örneği kullanılır.</p>
          <div className="flex flex-wrap gap-2">
            {([["x", "Yatay örnek konumu (X)", source.width], ["y", "Dikey örnek konumu (Y)", source.height]] as const).map(([field, label, size]) =>
              <label key={field}>{label}
                <input className="block rounded border border-cyan-900 bg-slate-950" type="number" step={1} min={1} max={size - 2}
                  value={sample[field]} onChange={event => {
                    if (!canEditSource()) return;
                    const value = event.currentTarget.value;
                    setSample(current => ({ ...current, [field]: value }));
                  }} />
              </label>)}
          </div>
          <button type="button" className={ctl} onClick={applyBalance}>Renk dengesini uygula</button>
          <button type="button" className={ctl} onClick={resetBalance} disabled={!settings.neutralBalance}>Renk dengesini kaldır</button>
          {balanceNotice && <p role="status">{balanceNotice}</p>}
        </fieldset>
        <fieldset className="rounded border border-cyan-950 p-3">
          <legend className="px-1 text-cyan-200">Bölgesel yumuşak ışık · 2B</legend>
          <p className="mb-3 text-slate-400">Seçtiğin bölgeyi kademeli aydınlatır veya koyulaştırır. Sahnenin derinliğini ya da gerçek gölgelerini hesaplamaz.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              ["strength", "Işık etkisi", -100],
              ["horizontal", "Yatay konum", 0],
              ["vertical", "Dikey konum", 0],
              ["spread", "Yayılım", 0],
            ] as const).map(([field, label, min]) => (
              <label key={field}>{label}: {settings.softLight[field]}
                <input className="block w-full" type="range" min={min} max={100}
                  value={settings.softLight[field]}
                  onChange={(event) => {
                    const value = event.currentTarget.valueAsNumber;
                    setSettings(current => ({ ...current, softLight: { ...current.softLight, [field]: value } }));
                  }} />
              </label>
            ))}
          </div>
          <button type="button" className={ctl + " mt-3"} onClick={() =>
            setSettings(current => ({ ...current, softLight: DEFAULT_SOFT_LIGHT }))}>Yalnız ışığı sıfırla</button>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ctl} onClick={() => { setSettings(defaults); setBalanceNotice(""); }}>Ayarları sıfırla</button>
          <button type="button" className={ctl} onClick={download} disabled={busy}>PNG kopyasını indir</button>
        </div>
      </>}
    </section>
  );
}
