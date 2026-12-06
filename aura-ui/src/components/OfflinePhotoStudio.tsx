import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import AppearancePresetComparison from "./AppearancePresetComparison";
import { movePhotoCrop, photoCropOverlay, parseTransparentCropMargin, transparentPhotoCrop, validatePhotoCrop, type TransparentCropResult, type CropInput, type PhotoCrop } from "../image/photoCrop";
import { NO_PHOTO_REFLECTION, orientedPhotoSize, turnPhoto, type PhotoOrientation, type PhotoReflection } from "../image/photoOrientation";
import { parsePhotoOutputFrame, type PhotoOutputFrame } from "../image/photoOutputFrame";
import { drawPhotoCopy } from "../image/renderPhotoCopy";
import { encodePhotoAppearance, readPhotoAppearance, type PhotoAppearance } from "../image/photoAppearancePreset";
import { DEFAULT_PHOTO_MASK, DEFAULT_SOFT_LIGHT, MAX_IMAGE_BYTES, PhotoInputError, photoInputErrorText, readPhotoHeader, type PhotoMode } from "../image/offlinePhoto";

const defaults: PhotoAppearance = {
  mode: "original", brightness: 0, contrast: 0, saturation: 0, softLight: DEFAULT_SOFT_LIGHT,
};
const modes: Array<[PhotoMode, string]> = [
  ["original", "Doğal"], ["grayscale", "Gri ton"], ["warm", "Sıcak"], ["cool", "Soğuk"],
];

export function AppearancePresetReview({ appearance, disabled, onApply, onDiscard, comparison }: {
  appearance: PhotoAppearance; disabled: boolean; onApply: () => void; onDiscard: () => void; comparison?: ReactNode;
}) {
  const { mode, brightness, contrast, saturation, softLight, colorMask } = appearance;
  return <section aria-label="Uygulanmamış görünüm ayarları" className="space-y-2 rounded border border-cyan-900 p-3">
    <p>Bu ayarlar henüz görsele uygulanmadı.</p>
    <p>Renk tonu: {modes.find(([value]) => value === mode)?.[1]} · Parlaklık: {brightness} · Kontrast: {contrast} · Doygunluk: {saturation}</p>
    <p>Bölgesel ışık: {softLight.strength} · Yatay: %{softLight.horizontal} · Dikey: %{softLight.vertical} · Yayılım: %{softLight.spread}</p>
    <p>{colorMask
      ? `Saydamlaştırma: ${colorMask.color} · Tolerans: %${colorMask.tolerance} · Geçiş: %${colorMask.feather}`
      : "Renge göre saydamlaştırma kapalı."}</p>
    {comparison}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="astral-pill" disabled={disabled} onClick={onApply}>Görünüm ayarlarını uygula</button>
      <button type="button" className="astral-pill" onClick={onDiscard}>Ayar önizlemesini kapat</button>
    </div>
  </section>;
}

const cropDirections = [
  ["left", "Sola", "ArrowLeft"], ["right", "Sağa", "ArrowRight"],
  ["up", "Yukarı", "ArrowUp"], ["down", "Aşağı", "ArrowDown"],
] as const;

export function PhotoCropMoveControls({ disabled, onMove, step, onStep }: {
  disabled: boolean; onMove: (direction: typeof cropDirections[number][0], step: 1 | 10) => void;
  step: 1 | 10; onStep: (step: 1 | 10) => void;
}) {
  return <fieldset className="my-2 rounded border border-cyan-900 p-2" disabled={disabled}
    onKeyDown={event => {
      if (disabled || event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement).tagName !== "BUTTON") return;
      const direction = cropDirections.find(entry => entry[2] === event.key);
      if (!direction) return;
      event.preventDefault();
      onMove(direction[0], step);
    }}>
    <legend>Kırpma seçimini taşı</legend>
    <p>Ok tuşları taşıma düğmelerine odaklandığında da çalışır. Kırpmayı önizleyene kadar kopya değişmez.</p>
    <div className="flex flex-wrap gap-2">
      {cropDirections.map(([direction, label]) => <button key={direction} type="button" className="astral-pill"
        onClick={() => onMove(direction, step)}>{label} taşı</button>)}
      <label>Taşıma adımı
        <select className="ml-2 bg-slate-950" value={step} onChange={event => onStep(event.currentTarget.value === "10" ? 10 : 1)}>
          <option value="1">1 piksel</option><option value="10">10 piksel</option>
        </select>
      </label>
    </div>
  </fieldset>;
}

const transparentCropMessage = {
  draft: "Saydam kenarlara göre seçim hazır. Kopyayı değiştirmek için Kırpmayı önizle’ye bas.",
  empty: "Görüntü tamamen saydam; geçerli bir kırpma seçimi oluşturulamadı.",
  unchanged: "Görünür pikseller tam çerçeveye yayılıyor; çıkarılacak saydam kenar yok.",
  "margin-full": "İstenen saydam pay tüm kaynak çerçeveyi kapsıyor; seçim değişmedi.",
  invalid: "Görüntü sınırları okunamadı; kırpma seçimi değişmedi.",
};

export function TransparentCropControl({ source, disabled, onReview, margin = 0 }: {
  source: ImageData; disabled: boolean; margin?: number; onReview: (result: TransparentCropResult) => void;
}) {
  return <button type="button" className="astral-pill" disabled={disabled}
    onClick={() => { if (!disabled) onReview(transparentPhotoCrop(source, margin)); }}>
    {margin ? "Saydam payla seçim oluştur" : "Saydam kenarlar olmadan seç"}
  </button>;
}

function fullCrop(source: ImageData): CropInput {
  return { left: "0", top: "0", width: String(source.width), height: String(source.height) };
}

export default function OfflinePhotoStudio() {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [source, setSource] = useState<ImageData | null>(null);
  const [settings, setSettings] = useState(defaults);
  const presetGeneration = useRef(0);
  const [preset, setPreset] = useState<{ source: ImageData; settings: PhotoAppearance } | null>(null);
  const [undoPreset, setUndoPreset] = useState<{ source: ImageData; before: PhotoAppearance; after: PhotoAppearance } | null>(null);
  const canUndoPreset = undoPreset?.source === source && undoPreset?.after === settings;
  const [cropStep, setCropStep] = useState<1 | 10>(1);
  const [showCropGuide, setShowCropGuide] = useState(false);
  const [trimMargin, setTrimMargin] = useState("0");
  const validTrimMargin = parseTransparentCropMargin(trimMargin);
  const [trimNotice, setTrimNotice] = useState<{ source: ImageData; text: string } | null>(null);
  const [cropDraft, setCropDraft] = useState<CropInput | null>(null);
  const [orientation, setOrientation] = useState<PhotoOrientation>(0);
  const [reflection, setReflection] = useState<PhotoReflection>(NO_PHOTO_REFLECTION);
  const [crop, setCrop] = useState<PhotoCrop | null>(null);
  const imageSize = source && orientedPhotoSize(crop ?? source, orientation);
  const [frameDraft, setFrameDraft] = useState<{ width: string; height: string } | null>(null);
  const [frame, setFrame] = useState<PhotoOutputFrame | null>(null);
  const validFrame = imageSize && frameDraft && parsePhotoOutputFrame(frameDraft.width, frameDraft.height, imageSize);
  const effectiveFrame = imageSize && frame && frame.width >= imageSize.width && frame.height >= imageSize.height ? frame : null;
  const appearanceComparison = useMemo(() => source && preset?.source === source ? {
    source, current: settings, candidate: preset.settings, crop, orientation, reflection, frame: effectiveFrame,
  } : null, [source, preset, settings, crop, orientation, reflection, effectiveFrame]);
  const outputSize = effectiveFrame ?? imageSize;
  const frameDoesNotFit = Boolean(frame && !effectiveFrame);
  const validCrop = source && cropDraft ? validatePhotoCrop(cropDraft, source) : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { generation.current++; presetGeneration.current++; }, []);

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
      drawPhotoCopy(canvas, source, settings, crop, orientation, effectiveFrame, reflection);
    });
    return () => cancelAnimationFrame(frame);
  }, [source, settings, crop, orientation, effectiveFrame, reflection]);

  function clear() {
    invalidatePreset();
    setUndoPreset(null);
    generation.current++;
    setSource(null);
    setFrame(null);
    setFrameDraft(null);
    setCrop(null);
    setOrientation(0);
    setReflection(NO_PHOTO_REFLECTION);
    setCropDraft(null);
    setTrimNotice(null);
    setShowCropGuide(false);
    setCropStep(1);
    setTrimMargin("0");
    setBusy(false);
    setError("");
    setSettings(defaults);
  }

  function invalidatePreset() {
    presetGeneration.current++;
    setPreset(null);
  }

  async function previewPreset(file: File) {
    if (!source || busy) return;
    const token = ++presetGeneration.current;
    setPreset(null); setError("");
    try {
      const loaded = await readPhotoAppearance(file);
      if (token === presetGeneration.current) setPreset({ source, settings: loaded });
    } catch (reason) { if (token === presetGeneration.current) setError(reason instanceof Error ? reason.message : "Görünüm ayarları açılamadı."); }
  }

  function downloadPreset() {
    if (!source || busy) return;
    try {
      const url = URL.createObjectURL(new Blob([encodePhotoAppearance(settings)], { type: "application/json" }));
      try {
        const link = document.createElement("a");
        link.href = url; link.download = "aura-gorunum-ayari.json"; link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch { setError("Görünüm ayarları indirilemedi."); }
  }

  async function load(file: File) {
    invalidatePreset();
    setUndoPreset(null);
    const token = ++generation.current;
    setError("");
    setBusy(true);
    try {
      if (file.size < 4 || file.size > MAX_IMAGE_BYTES) throw new PhotoInputError("En fazla 12 MB boyutunda bir görsel seç.");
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
          throw new PhotoInputError("Görsel boyutları doğrulanamadı.");
        }
        const sameOrientation = bitmap.width === meta.width;
        const canvas = document.createElement("canvas");
        canvas.width = sameOrientation ? meta.outputWidth : meta.outputHeight;
        canvas.height = sameOrientation ? meta.outputHeight : meta.outputWidth;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new PhotoInputError("Görsel düzenleme tuvali bu cihazda açılamadı.");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const next = ctx.getImageData(0, 0, canvas.width, canvas.height);
        setSource(next);
        setFrame(null);
        setFrameDraft(null);
        setCrop(null);
        setOrientation(0);
        setReflection(NO_PHOTO_REFLECTION);
        setCropDraft(fullCrop(next));
        setTrimNotice(null);
        setShowCropGuide(false);
        setCropStep(1);
        setTrimMargin("0");
        setSettings(defaults);
      } finally {
        bitmap.close();
      }
    } catch (reason) {
      if (token === generation.current) setError(photoInputErrorText(reason));
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }

  function download() {
    const canvas = after.current;
    const token = generation.current;
    if (!canvas || !source || frameDoesNotFit) return;
    // Render current controls synchronously; do not export an earlier animation frame.
    if (!drawPhotoCopy(canvas, source, settings, crop, orientation, effectiveFrame, reflection)) { setError("Dışa aktarma hazırlanamadı."); return; }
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
            <div className="relative max-w-full overflow-hidden rounded border border-cyan-950"
              style={{ width: Math.min(source.width, source.width * 320 / source.height) }}>
              <canvas ref={before} aria-label="Değiştirilmemiş önizleme" role="img" className="block h-auto w-full" />
              {showCropGuide && validCrop && !busy && <div aria-hidden="true"
                className="pointer-events-none absolute box-border border-2 border-dashed border-yellow-300"
                style={{ ...photoCropOverlay(validCrop, source), boxShadow: "0 0 0 1800px rgba(0,0,0,.42), inset 0 0 0 1px #111" }} />}
            </div>
            <figcaption className="mt-1 text-slate-300">Önce</figcaption>
          </figure>
          <figure>
            <canvas ref={after} aria-label="Düzenlenmiş önizleme" role="img" className="h-auto max-h-80 max-w-full rounded border border-cyan-950"
              style={settings.colorMask || effectiveFrame ? { background: "repeating-conic-gradient(#30414e 0% 25%, #1d2b37 0% 50%) 0 0 / 16px 16px" } : undefined} />
            <figcaption className="mt-1 text-slate-300">Sonra · {outputSize?.width} × {outputSize?.height} piksel</figcaption>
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
          <label>Renk doygunluğu: {settings.saturation ?? 0}
            <input className="block w-full" type="range" min={-100} max={100} value={settings.saturation ?? 0}
              onChange={event => {
                const saturation = event.currentTarget.valueAsNumber;
                setSettings(current => ({ ...current, saturation }));
              }} />
          </label>
          <button type="button" className={ctl} disabled={!settings.saturation}
            onClick={() => setSettings(current => ({ ...current, saturation: 0 }))}>Yalnız doygunluğu sıfırla</button>
        </fieldset>
        <fieldset className="rounded border border-cyan-950 p-3" disabled={busy}>
          <legend className="px-1 text-cyan-200">Yeniden kullanılabilir görünüm ayarları</legend>
          <p>Renk, ışık ve saydamlaştırma değerleri kaydedilir. Görsel, kırpma, dönüş ve tuval dosyaya eklenmez.</p>
          <div className="my-2 flex flex-wrap gap-2">
            <button type="button" className={ctl} onClick={downloadPreset}>Görünüm ayarlarını indir</button>
            <label>Yerel ayar dosyasını aç (JSON, en fazla 1 KiB)
              <input type="file" accept=".json,application/json" className="block max-w-full" onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void previewPreset(file);
              }} />
            </label>
          </div>
          {preset?.source === source && <AppearancePresetReview appearance={preset.settings} disabled={busy}
            comparison={appearanceComparison ? <AppearancePresetComparison input={appearanceComparison} /> : undefined}
            onApply={() => {
              if (!busy && preset.source === source) {
                setUndoPreset({ source, before: settings, after: preset.settings });
                setSettings(preset.settings); invalidatePreset(); setError("");
              }
            }} onDiscard={invalidatePreset} />}
          {canUndoPreset && undoPreset && <button type="button" className={ctl} onClick={() => {
            if (canUndoPreset) { setSettings(undoPreset.before); setUndoPreset(null); invalidatePreset(); }
          }}>Son ayar aktarımını geri al</button>}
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
        <fieldset className="rounded border border-cyan-950 p-3" disabled={busy}>
          <legend className="px-1 text-cyan-200">Renge göre saydamlaştır</legend>
          <p className="mb-2 text-slate-400">Tek renkli fonlar için. Seçilen renge yakın bütün pikseller etkilenir; nesne ile fon otomatik ayrılmaz. Kareli zemin yalnızca önizlemede görünür.</p>
          <label className="block">
            <input type="checkbox" className="mr-2" checked={Boolean(settings.colorMask)}
              onChange={event => {
                const enabled = event.currentTarget.checked;
                setSettings(current => ({ ...current, colorMask: enabled ? DEFAULT_PHOTO_MASK : undefined }));
              }} />
            Kopyada seçili rengi saydamlaştır
          </label>
          {settings.colorMask && <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <label>Saydamlaştırılacak renk
              <input type="color" className="ml-2" value={settings.colorMask.color}
                onChange={event => {
                  const color = event.currentTarget.value;
                  setSettings(current => current.colorMask
                    ? { ...current, colorMask: { ...current.colorMask, color } } : current);
                }} />
            </label>
            {([["tolerance", "Renk toleransı"], ["feather", "Geçiş yumuşaklığı"]] as const).map(([field, label]) => (
              <label key={field}>{label}: %{settings.colorMask?.[field]}
                <input type="range" min={0} max={100} className="block w-full" value={settings.colorMask?.[field]}
                  onChange={event => {
                    const value = event.currentTarget.valueAsNumber;
                    setSettings(current => current.colorMask
                      ? { ...current, colorMask: { ...current.colorMask, [field]: value } } : current);
                  }} />
              </label>
            ))}
          </div>}
        </fieldset>
        {cropDraft && <fieldset className="rounded border border-cyan-950 p-3" disabled={busy}>
          <legend className="px-1 text-cyan-200">Kopyayı kırp</legend>
          <p>Sol üst köşe (0, 0). Koordinatlar önceki görünümün {source.width} × {source.height} piksellik çalışma kopyasına aittir.</p>
          <div className="my-2 grid gap-2 sm:grid-cols-4">
            {([["left", "Soldan"], ["top", "Üstten"], ["width", "Genişlik"], ["height", "Yükseklik"]] as const).map(([field, label]) =>
              <label key={field}>{label} (piksel)
                <input type="text" inputMode="numeric" maxLength={4} value={cropDraft[field]}
                  className="block w-full rounded border border-cyan-900 bg-slate-950 p-2"
                  onChange={event => {
                    const value = event.currentTarget.value;
                    setTrimNotice(null);
                    setCropDraft(current => current ? { ...current, [field]: value } : current);
                  }} />
              </label>)}
          </div>
          <label className="block"><input type="checkbox" className="mr-2" checked={showCropGuide}
            onChange={event => setShowCropGuide(event.currentTarget.checked)} />Seçimi önceki görünümde göster</label>
          <PhotoCropMoveControls disabled={!validCrop || busy} step={cropStep} onStep={setCropStep}
            onMove={(direction, step) => {
              setTrimNotice(null);
              setCropDraft(current => current && movePhotoCrop(current, source, direction, step));
            }} />
          <p>Bu seçim önceki görünümdeki tamamen saydam dış kenarlara bakar. Yarı saydam pikselleri ve iç boşlukları korur.</p>
          <label className="block">Korunacak saydam kenar payı (piksel)
            <input type="text" inputMode="numeric" maxLength={3} value={trimMargin}
              className="ml-2 w-20 rounded border border-cyan-900 bg-slate-950 p-1"
              aria-invalid={validTrimMargin === null}
              onChange={event => { setTrimMargin(event.currentTarget.value); setTrimNotice(null); }} />
          </label>
          <p>0–128 piksel. Kaynak kenarına gelindiğinde pay durur; yeni piksel eklenmez.</p>
          {validTrimMargin === null && <p role="status">Saydam kenar payı 0–128 arasında bir tam sayı olmalı.</p>}
          <TransparentCropControl source={source} disabled={busy || validTrimMargin === null}
            margin={validTrimMargin ?? 0} onReview={result => {
            if (result.kind === "draft") {
              setCropDraft(result.crop);
              setShowCropGuide(true);
            }
            setTrimNotice({ source, text: transparentCropMessage[result.kind] });
          }} />
          {trimNotice?.source === source && <p role="status">{trimNotice.text}</p>}
          <p role="status">{validCrop
            ? `Seçim: soldan ${validCrop.left}, üstten ${validCrop.top} · ${validCrop.width} × ${validCrop.height} piksel`
            : "Seçim, görüntü sınırları içinde ve sıfırdan büyük olmalı."}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={ctl} disabled={!validCrop}
              onClick={() => { if (validCrop) { setTrimNotice(null); setCrop(validCrop); } }}>Kırpmayı önizle</button>
            <button type="button" className={ctl} disabled={!crop}
              onClick={() => { setCrop(null); setTrimNotice(null); setCropDraft(fullCrop(source)); }}>Kırpmayı geri al</button>
          </div>
          {crop && <p className="mt-2">Önizleme ve PNG, uygulanan kırpmayı kullanır. Sayıları değiştirmek tek başına kopyayı değiştirmez.</p>}
        </fieldset>}
        <fieldset className="rounded border border-cyan-950 p-3" disabled={busy}>
          <legend className="px-1 text-cyan-200">Çalışma kopyasının yönü</legend>
          <p>Kırpma önceki görünümün koordinatlarında kalır. Dönüş ve yansıtma yalnız düzenlenmiş kopyayı ve PNG’yi etkiler. Yansıtma, döndürülmüş görünümün yönlerine göre uygulanır.</p>
          <div className="my-2 flex flex-wrap gap-2">
            <button type="button" className={ctl} onClick={() => setOrientation(current => turnPhoto(current, -1))}>90° sola döndür</button>
            <button type="button" className={ctl} onClick={() => setOrientation(current => turnPhoto(current, 1))}>90° sağa döndür</button>
            <button type="button" className={ctl} disabled={orientation === 0} onClick={() => setOrientation(0)}>Yalnız yönü sıfırla</button>
          </div>
          <div className="my-2 flex flex-wrap gap-3">
            {([["horizontal", "Yatay yansıt (sağ ↔ sol)"], ["vertical", "Dikey yansıt (üst ↔ alt)"]] as const).map(([axis, label]) => (
              <label key={axis} className="inline-flex items-center gap-2">
                <input type="checkbox" checked={reflection[axis]} onChange={event => {
                  const value = event.currentTarget.checked;
                  setReflection(current => ({ ...current, [axis]: value }));
                }} />
                {label}
              </label>
            ))}
          </div>
          <p role="status">Dönüş: {orientation * 90}°</p>
        </fieldset>
        {imageSize && <fieldset className="rounded border border-cyan-950 p-3" disabled={busy}>
          <legend className="px-1 text-cyan-200">Saydam PNG tuvali</legend>
          <p>Görseli seçilen boyutta ortalar; pikselleri büyütmez veya kırpmaz. Her kenar en fazla 1280 piksel olabilir.</p>
          <div className="my-2 flex flex-wrap gap-2">
            {([["width", "Tuval genişliği"], ["height", "Tuval yüksekliği"]] as const).map(([field, label]) => (
              <label key={field}>{label} (piksel)
                <input type="text" inputMode="numeric" maxLength={4}
                  className="block rounded border border-cyan-900 bg-slate-950 p-2"
                  value={frameDraft?.[field] ?? String(imageSize[field])}
                  onChange={event => {
                    const value = event.currentTarget.value;
                    setFrameDraft(current => ({ width: String(imageSize.width), height: String(imageSize.height),
                      ...current, [field]: value }));
                  }} />
              </label>
            ))}
          </div>
          {frameDraft && !validFrame && <p role="status">Her kenar en az görsel kadar ve en fazla 1280 piksel olmalı. Tam sayı gir.</p>}
          {frameDoesNotFit && <p role="alert">Görsel artık seçilen tuvale sığmıyor. Önizleme tuvalsiz gösteriliyor. PNG’yi indirmek için tuvali büyüt veya kaldır.</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={ctl} onClick={() => {
              const edge = String(Math.max(imageSize.width, imageSize.height));
              setFrameDraft({ width: edge, height: edge });
            }}>Kare tuval ölçülerini doldur</button>
            <button type="button" className={ctl} disabled={!validFrame} onClick={() => validFrame && setFrame(validFrame)}>Tuvali önizle</button>
            <button type="button" className={ctl} disabled={!frame} onClick={() => { setFrame(null); setFrameDraft(null); }}>Saydam tuvali kaldır</button>
          </div>
        </fieldset>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ctl} onClick={() => { invalidatePreset(); setUndoPreset(null); setSettings(defaults); setOrientation(0); setReflection(NO_PHOTO_REFLECTION); setCrop(null); setTrimNotice(null); setTrimMargin("0"); setCropDraft(fullCrop(source)); setFrame(null); setFrameDraft(null); }}>Ayarları sıfırla</button>
          <button type="button" className={ctl} onClick={download} disabled={busy || frameDoesNotFit}>PNG kopyasını indir</button>
        </div>
      </>}
    </section>
  );
}
