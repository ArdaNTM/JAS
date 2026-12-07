import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { adjustPhoto, copyPhotoCrop, DEFAULT_SOFT_LIGHT, findVisiblePhotoBounds, MAX_IMAGE_BYTES, readPhotoHeader, type PhotoAdjustments, type PhotoCrop, type PhotoMode } from "../image/offlinePhoto";

import { DrawerImageVisibility } from "./drawerImageVisibility";

const defaults: PhotoAdjustments & { softLight: typeof DEFAULT_SOFT_LIGHT } = {
  mode: "original", brightness: 0, contrast: 0, softLight: DEFAULT_SOFT_LIGHT,
};
const modes: Array<[PhotoMode, string]> = [
  ["original", "Doğal"], ["grayscale", "Gri ton"], ["warm", "Sıcak"], ["cool", "Soğuk"],
];

function paintOutput(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments, crop: PhotoCrop | null) {
  canvas.width = crop?.width ?? source.width;
  canvas.height = crop?.height ?? source.height;
  const context = canvas.getContext("2d");
  if (!context) return false;
  const frame = context.createImageData(canvas.width, canvas.height);
  // Apply light in the source coordinate space so cropping cannot shift the light.
  const adjusted = adjustPhoto(source.data, settings, source);
  if (crop) copyPhotoCrop(frame.data, adjusted, source.width, crop);
  else frame.data.set(adjusted);
  context.putImageData(frame, 0, 0);
  return true;
}

export default function OfflinePhotoStudio() {
  const visible = useContext(DrawerImageVisibility);
  const scope = useMemo(() => visible ? {} : null, [visible]);
  const activeScope = useRef<typeof scope>(null);
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [source, setSource] = useState<ImageData | null>(null);
  const revision = useRef(0);
  const reviewRevision = useRef(0);
  const [settings, setSettings] = useState(defaults);
  const [cropReview, setCropReview] = useState<PhotoCrop | null | undefined>(undefined);
  const [crop, setCrop] = useState<PhotoCrop | null>(null);
  const renderedRevision = revision.current;
  const renderedGeneration = generation.current;
  const renderedReview = reviewRevision.current;
  const inScope = () => scope !== null && activeScope.current === scope;

  useLayoutEffect(() => {
    activeScope.current = scope;
    if (!scope) {
      setBusy(false);
      setCropReview(undefined);
    }
    return () => { if (activeScope.current === scope) activeScope.current = null; };
  }, [scope]);

  function changeSettings(update: typeof defaults | ((current: typeof defaults) => typeof defaults)) {
    if (!inScope() || renderedGeneration !== generation.current) return;
    revision.current++;
    setSettings(update);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    if (!visible || !source || !before.current) return;
    const canvas = before.current;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d")?.putImageData(source, 0, 0);
  }, [visible, source]);

  useEffect(() => {
    const canvas = after.current;
    if (!visible || !source || !canvas) return;
    const frame = requestAnimationFrame(() => {
      paintOutput(canvas, source, settings, crop);
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, source, settings, crop]);

  function clear() {
    if (!inScope()) return;
    generation.current++;
    setSource(null);
    setCrop(null);
    setCropReview(undefined);
    setBusy(false);
    setError("");
    setSettings(defaults);
  }

  async function load(file: File) {
    if (!inScope()) return;
    const token = ++generation.current;
    setSource(null);
    setCrop(null);
    setCropReview(undefined);
    setError("");
    setBusy(true);
    try {
      if (file.size < 4 || file.size > MAX_IMAGE_BYTES) throw new Error("En fazla 12 MB boyutunda bir görsel seç.");
      const bytes = await file.arrayBuffer();
      if (!inScope() || token !== generation.current) return;
      const meta = readPhotoHeader(new Uint8Array(bytes));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: meta.mime }),
        { imageOrientation: "from-image" });
      try {
        if (!inScope() || token !== generation.current) return;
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
      if (inScope() && token === generation.current) setError(reason instanceof Error
        && reason.name !== "InvalidStateError" ? reason.message : "Görsel okunamadı.");
    } finally {
      if (inScope() && token === generation.current) setBusy(false);
    }
  }

  function download() {
    const canvas = after.current;
    if (!inScope() || !canvas || !source || busy || renderedGeneration !== generation.current || renderedRevision !== revision.current) return;
    // Render current controls synchronously; do not export an earlier animation frame.
    if (!paintOutput(canvas, source, settings, crop)) { setError("Dışa aktarma hazırlanamadı."); return; }
    canvas.toBlob((blob) => {
      if (!inScope() || renderedGeneration !== generation.current || renderedRevision !== revision.current) return;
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
            <figcaption className="mt-1 text-slate-300">Sonra · {crop?.width ?? source.width} × {crop?.height ?? source.height} piksel</figcaption>
          </figure>
        </div>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-cyan-200">Düzenleme araçları</legend>
          <label className="space-y-1">Renk tonu
            <select className="block w-full rounded border border-cyan-900 bg-slate-950 p-2" value={settings.mode}
              onChange={(e) => changeSettings({ ...settings, mode: e.target.value as PhotoMode })}>
              {modes.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          {([["brightness", "Parlaklık"], ["contrast", "Kontrast"]] as const).map(([field, label]) => (
            <label key={field}>{label}: {settings[field]}
              <input className="block w-full" type="range" min={-100} max={100} value={settings[field]}
                onChange={(event) => changeSettings({ ...settings, [field]: event.currentTarget.valueAsNumber })} />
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
                    changeSettings(current => ({ ...current, softLight: { ...current.softLight, [field]: value } }));
                  }} />
              </label>
            ))}
          </div>
          <button type="button" className={ctl + " mt-3"} onClick={() =>
            changeSettings(current => ({ ...current, softLight: DEFAULT_SOFT_LIGHT }))}>Yalnız ışığı sıfırla</button>
        </fieldset>
        <fieldset className="rounded border border-cyan-950 p-3">
          <legend className="px-1 text-cyan-200">Saydam kenarları kırp</legend>
          <p className="mb-3 text-slate-400">Önizlemenin çevresindeki tam saydam kenarları kaldırır; yarı saydam pikselleri korur.</p>
          {!crop && <button type="button" className={ctl} onClick={() => {
            if (!inScope() || renderedGeneration !== generation.current || renderedReview !== reviewRevision.current) return;
            reviewRevision.current++;
            setCropReview(findVisiblePhotoBounds(source));
          }}>Kırpma sınırlarını göster</button>}
          {!crop && cropReview === null && <p role="status">Önizleme tamamen saydam; kırpılacak bir içerik yok.</p>}
          {!crop && cropReview && cropReview.width === source.width && cropReview.height === source.height
            && <p role="status">Dış kenarlarda kaldırılabilecek saydam alan yok.</p>}
          {!crop && cropReview && (cropReview.width < source.width || cropReview.height < source.height) && <>
            <p role="status">{source.width} × {source.height} → {cropReview.width} × {cropReview.height} piksel.
              Soldan {cropReview.x}, üstten {cropReview.y} piksel.</p>
            <button type="button" className={ctl} onClick={() => {
              if (!inScope() || renderedGeneration !== generation.current || renderedRevision !== revision.current
                || renderedReview !== reviewRevision.current) return;
              revision.current++;
              reviewRevision.current++;
              setCrop(cropReview);
              setCropReview(undefined);
            }}>Kırpmayı uygula</button>
            <button type="button" className={ctl} onClick={() => {
              if (!inScope() || renderedGeneration !== generation.current || renderedReview !== reviewRevision.current) return;
              reviewRevision.current++;
              setCropReview(undefined);
            }}>Kırpmadan vazgeç</button>
          </>}
          {crop && <button type="button" className={ctl} onClick={() => {
            if (!inScope() || renderedGeneration !== generation.current || renderedRevision !== revision.current) return;
            revision.current++;
            setCrop(null);
          }}>Kırpmayı geri al</button>}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ctl} onClick={() => changeSettings(defaults)}>Renk ve ışığı sıfırla</button>
          <button type="button" className={ctl} onClick={download} disabled={busy}>PNG kopyasını indir</button>
        </div>
      </>}
    </section>
  );
}
