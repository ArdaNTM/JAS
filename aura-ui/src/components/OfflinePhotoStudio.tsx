import { useEffect, useRef, useState } from "react";
import { drawPhotoComparison, encodeEditedPhoto, type PhotoDifferenceStats } from "../image/photoPixelComparison";
import { DEFAULT_SOFT_LIGHT, MAX_IMAGE_BYTES, readPhotoHeader, type PhotoAdjustments, type PhotoMode } from "../image/offlinePhoto";

const defaults: PhotoAdjustments & { softLight: typeof DEFAULT_SOFT_LIGHT } = {
  mode: "original", brightness: 0, contrast: 0, softLight: DEFAULT_SOFT_LIGHT,
};
const modes: Array<[PhotoMode, string]> = [
  ["original", "Doğal"], ["grayscale", "Gri ton"], ["warm", "Sıcak"], ["cool", "Soğuk"],
];

export function PhotoDifferenceControl({ show, busy, onToggle, stats }: {
  show: boolean; busy: boolean; onToggle: (value: boolean) => void; stats: PhotoDifferenceStats | null;
}) {
  return <section aria-label="Kaynakla piksel farkı" className="space-y-1">
    <label className="block"><input type="checkbox" checked={show} disabled={busy}
      onChange={event => { if (!busy) onToggle(event.currentTarget.checked); }} /> Sonra görünümünde piksel farkını göster</label>
    {show && <>
      <p>Camgöbeği maske değişen pikselleri gösterir. Renk farkı saydamlıkla azalır; tam saydam pikseller sayılmaz. PNG kopyasında maske yoktur.</p>
      <p role="status">{stats ? `${stats.visible.toLocaleString("tr-TR")} görünür pikselden ${stats.changed.toLocaleString("tr-TR")} tanesi değişti.`
        : "Piksel farkı hesaplanıyor…"}</p>
    </>}
  </section>;
}

export default function OfflinePhotoStudio() {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [source, setSource] = useState<ImageData | null>(null);
  const [settings, setSettings] = useState(defaults);
  const [showDifference, setShowDifference] = useState(false);
  const [comparison, setComparison] = useState<{ source: ImageData; settings: typeof defaults; stats: PhotoDifferenceStats } | null>(null);
  const stats = comparison && comparison.source === source && comparison.settings === settings ? comparison.stats : null;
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
      const current = drawPhotoComparison(canvas, source, settings, showDifference ? "difference" : "edited");
      if (current?.stats) setComparison({ source, settings, stats: current.stats });
    });
    return () => cancelAnimationFrame(frame);
  }, [source, settings, showDifference]);

  function clear() {
    generation.current++;
    setSource(null);
    setShowDifference(false);
    setComparison(null);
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
        setShowDifference(false);
        setComparison(null);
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
    const token = generation.current;
    if (!source || busy) return;
    if (!encodeEditedPhoto(source, settings, blob => {
      if (token !== generation.current) return;
      if (!blob) { setError("PNG oluşturulamadı."); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = "aura-duzenlenmis-kopya.png";
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    })) setError("Dışa aktarma hazırlanamadı.");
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
            <canvas ref={after} aria-label={showDifference ? "Piksel farkı maskesi" : "Düzenlenmiş önizleme"} role="img"
              className={"h-auto max-h-80 max-w-full rounded border border-cyan-950" + (showDifference ? " bg-slate-950" : "")} />
            <figcaption className="mt-1 text-slate-300">{showDifference ? "Fark görünümü" : "Sonra"} · {source.width} × {source.height} piksel</figcaption>
          </figure>
        </div>
        <PhotoDifferenceControl show={showDifference} busy={busy} stats={stats} onToggle={setShowDifference} />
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
          <button type="button" className={ctl} onClick={() => setSettings(defaults)}>Ayarları sıfırla</button>
          <button type="button" className={ctl} onClick={download} disabled={busy}>PNG kopyasını indir</button>
        </div>
      </>}
    </section>
  );
}
