import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPhotoComparisonRenderer, encodeEditedPhoto, type PhotoClippingStats, type PhotoComparisonView, type PhotoDifferenceStats } from "../image/photoPixelComparison";
import { DEFAULT_PHOTO_CHANNELS, DEFAULT_SOFT_LIGHT, MAX_IMAGE_BYTES, PHOTO_CHANNEL_LIMIT, photoChannelOffset, readPhotoHeader, type PhotoMode } from "../image/offlinePhoto";
import { addPhotoAdjustment, applyPhotoReference, beginPhotoHistory, closePhotoAdjustmentGroup, DEFAULT_PHOTO_ADJUSTMENTS,
  photoReferenceChanges, stepPhotoAdjustment, type PhotoReferenceScope } from "../image/photoAdjustmentHistory";

import { createPhotoPngPreparation, verifyPhotoPng, type PhotoPngTicket } from "../image/photoPngPreparation";

const usePhotoCommit = import.meta.env.SSR ? useEffect : useLayoutEffect;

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

export function PhotoClippingControl({ show, busy, onToggle, stats }: {
  show: boolean; busy: boolean; onToggle: (value: boolean) => void; stats: PhotoClippingStats | null;
}) {
  const count = (value: number) => value.toLocaleString("tr-TR");
  return <section aria-label="Yeni renk kanalı kırpılması" className="space-y-1">
    <label className="block"><input type="checkbox" checked={show} disabled={busy}
      onChange={event => { if (!busy) onToggle(event.currentTarget.checked); }} /> Yeni renk kanalı kırpılmasını göster</label>
    {show && <>
      <p>Bu maske, düzenlemenin 0 veya 255 değerine ittiği renk kanallarını gösterir. Aynı sınırda kalan kanallar ve tam saydam pikseller sayılmaz. PNG kopyasında maske yoktur.</p>
      <p role="status">{stats
        ? `Yalnız gölge (mavi): ${count(stats.shadow)} · Yalnız parlak alan (sarı): ${count(stats.highlight)} · İkisi birden (mor): ${count(stats.mixed)} piksel.`
        : "Yeni renk kırpılması hesaplanıyor…"}</p>
    </>}
  </section>;
}

export function PhotoSplitControl({ show, busy, percent, pinned = false, onToggle, onMove }: {
  show: boolean; busy: boolean; percent: number; pinned?: boolean; onToggle: (value: boolean) => void; onMove: (value: number) => void;
}) {
  return <section aria-label="Önce ve sonra karşılaştırması" className="space-y-1">
    <label className="block"><input type="checkbox" checked={show} disabled={busy}
      onChange={event => { if (!busy) onToggle(event.currentTarget.checked); }} /> Önceyi ve sonrayı tek görüntüde karşılaştır</label>
    {show && <>
      <label className="block">Ayırıcı konumu: %{percent}
        <input className="block w-full" type="range" min={0} max={100} step={1} value={percent}
          aria-valuetext={`Sol tarafta yüzde ${percent} ${pinned ? "sabitlenen düzenleme" : "önce"}, sağ tarafta yüzde ${100 - percent} ${pinned ? "güncel düzenleme" : "sonra"}`}
          disabled={busy} onChange={event => {
            const next = event.currentTarget.valueAsNumber;
            if (!busy && Number.isInteger(next) && next >= 0 && next <= 100) onMove(next);
          }} />
      </label>
      <p>{pinned ? "Sol taraf sabitlenen düzenlemeyi, sağ taraf güncel düzenlemeyi gösterir." : "Sol taraf önceki, sağ taraf düzenlenmiş hâli gösterir."} İkisi aynı piksel hizasında ve aynı saydamlıktadır. PNG kopyasının tamamı güncel düzenlemeyi içerir.</p>
    </>}
  </section>;
}

export function PhotoReferenceControls({ busy, pinned, same, onPin, onClear }: {
  busy: boolean; pinned: boolean; same: boolean; onPin: () => void; onClear: () => void;
}) {
  return <section aria-label="Karşılaştırma referansı" className="space-y-1">
    <button type="button" disabled={busy || same} onClick={() => { if (!busy && !same) onPin(); }}>
      {pinned ? "Güncel düzenlemeyi referans yap" : "Güncel düzenlemeyi sabitle"}
    </button>
    {pinned && <button type="button" disabled={busy} onClick={() => { if (!busy) onClear(); }}>Sol tarafta orijinali göster</button>}
    <p role="status">{pinned ? (same ? "İki taraf aynı düzenlemede. Farkı görmek için yeni bir ayar yap." :
      "Sabitlenen düzenleme yalnız karşılaştırmada kullanılıyor.") : "Sol taraf orijinali gösteriyor."}</p>
  </section>;
}

const referenceActions: Array<[PhotoReferenceScope, string]> = [
  ["color", "Yalnız renk ayarlarını al"],
  ["light", "Yalnız bölgesel ışığı al"],
  ["all", "Tüm ayarları al"],
];

export function PhotoReferenceApplyControls({ changes, busy, onApply, buttonClass }: {
  changes: Record<PhotoReferenceScope, boolean>; busy: boolean;
  onApply: (scope: PhotoReferenceScope) => void; buttonClass: string;
}) {
  return <fieldset disabled={busy} className="space-y-2 rounded border border-cyan-950 p-3">
    <legend className="px-1 text-cyan-200">Sabitlenen düzenlemeden ayar al</legend>
    <p>Seçtiğin ayarlar sağdaki güncel düzenlemeye uygulanır. İşlemi tek adımda geri alabilirsin.</p>
    <div className="flex flex-wrap gap-2">
      {referenceActions.map(([scope, label]) => <button key={scope} type="button" className={buttonClass}
        disabled={busy || !changes[scope]} onClick={() => { if (!busy && changes[scope]) onApply(scope); }}>{label}</button>)}
    </div>
  </fieldset>;
}

export function PhotoAdjustmentHistoryControls({ undo, redo, busy, onStep, buttonClass }: {
  undo: boolean; redo: boolean; busy: boolean; onStep: (direction: "undo" | "redo") => void; buttonClass: string;
}) {
  return <div role="group" aria-label="Görsel düzenleme geçmişi" className="flex flex-wrap gap-2">
    <button className={buttonClass} type="button" disabled={busy || !undo}
      onClick={() => { if (!busy && undo) onStep("undo"); }}>Geri al</button>
    <button className={buttonClass} type="button" disabled={busy || !redo}
      onClick={() => { if (!busy && redo) onStep("redo"); }}>Yinele</button>
    <small>Son 16 düzenleme bu görsel açıkken geri alınabilir.</small>
  </div>;
}

export default function OfflinePhotoStudio() {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [source, setSource] = useState<ImageData | null>(null);
  const revision = useRef(0);
  const [history, setHistory] = useState(beginPhotoHistory);
  const settings = history.current;
  const [previewMode, setPreviewMode] = useState<PhotoComparisonView>("edited");
  const [splitPercent, setSplitPercent] = useState(50);
  const [comparisonRenderer] = useState(createPhotoComparisonRenderer);
  const [reference, setReference] = useState<Readonly<{ source: ImageData; settings: typeof settings }> | null>(null);
  const activeReference = reference?.source === source ? reference : null;
  const referenceChanges = activeReference ? photoReferenceChanges(settings, activeReference.settings) : null;
  const renderedGeneration = generation.current;
  const renderedRevision = revision.current;
  const splitPosition = previewMode === "split" ? splitPercent : 50;
  const showSplit = previewMode === "split";
  const showDifference = previewMode === "difference";
  const showClipping = previewMode === "clipping";
  const [comparison, setComparison] = useState<{ source: ImageData; settings: typeof DEFAULT_PHOTO_ADJUSTMENTS; mode: typeof previewMode; stats: PhotoDifferenceStats | null; clipping: PhotoClippingStats | null } | null>(null);
  const matchingComparison = comparison && comparison.source === source && comparison.settings === settings && comparison.mode === previewMode
    ? comparison : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pngGate] = useState(createPhotoPngPreparation);
  const [png, setPng] = useState<null | { ticket: PhotoPngTicket; blob: Blob | null }>(null);
  usePhotoCommit(() => () => { generation.current++; pngGate.invalidate(); }, [pngGate]);

  function discardPng() {
    pngGate.invalidate();
    setPng(null);
  }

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
      const current = comparisonRenderer.draw(canvas, source, settings, previewMode, splitPosition, activeReference);
      if (current) setComparison({ source, settings, mode: previewMode, ...current });
    });
    return () => cancelAnimationFrame(frame);
  }, [source, settings, previewMode, splitPosition, comparisonRenderer, activeReference]);

  function clear() {
    discardPng();
    comparisonRenderer.clear();
    generation.current++;
    setSource(null);
    setReference(null);
    setPreviewMode("edited");
    setSplitPercent(50);
    setComparison(null);
    setBusy(false);
    setError("");
    setHistory(beginPhotoHistory());
  }

  async function load(file: File) {
    discardPng();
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
        comparisonRenderer.clear();
        setReference(null);
        setSource(ctx.getImageData(0, 0, canvas.width, canvas.height));
        setPreviewMode("edited");
        setSplitPercent(50);
        setComparison(null);
        setHistory(beginPhotoHistory());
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

  function preparePng() {
    if (!source || busy || renderedGeneration !== generation.current || renderedRevision !== revision.current) return;
    const ticket = pngGate.begin(renderedGeneration, renderedRevision);
    if (!ticket) return;
    setError("");
    setPng({ ticket, blob: null });
    const fail = () => {
      if (!pngGate.owns(ticket, generation.current, revision.current)) return;
      discardPng();
      setError("Düzenlenen PNG doğrulanamadı. Yeniden hazırlayabilirsin.");
    };
    try {
      if (!encodeEditedPhoto(source, settings, blob => {
        if (!pngGate.owns(ticket, generation.current, revision.current)) return;
        void verifyPhotoPng(blob, source.width, source.height).then(verified => {
          if (!verified) { fail(); return; }
          if (pngGate.prepared(ticket, generation.current, revision.current)) setPng({ ticket, blob: verified });
        });
      })) fail();
    } catch { fail(); }
  }

  function savePng() {
    if (!png?.blob || busy || !pngGate.take(png.ticket, generation.current, revision.current)) return;
    setPng(null);
    const blob = png.blob;
    let url = "";
    try {
      url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = "aura-duzenlenmis-kopya.png";
      link.href = url;
      link.click();
    } catch { setError("PNG kopyası indirilemedi."); }
    finally {
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function adjust(update: (value: typeof settings) => typeof settings, group: string | null = null) {
    if (busy) return;
    discardPng();
    revision.current++;
    setHistory(current => addPhotoAdjustment(current, update(current.current), group));
  }

  function step(direction: "undo" | "redo") {
    if (busy) return;
    discardPng();
    revision.current++;
    setHistory(current => stepPhotoAdjustment(current, direction));
  }

  function takeReference(scope: PhotoReferenceScope) {
    if (busy || !showSplit || !activeReference || !referenceChanges?.[scope]
      || renderedGeneration !== generation.current || renderedRevision !== revision.current) return;
    discardPng();
    revision.current++;
    setHistory(current => applyPhotoReference(current, activeReference.settings, scope));
  }

  const endGroup = () => setHistory(closePhotoAdjustmentGroup);
  const sliderEnd = { onBlur: endGroup, onPointerUp: endGroup, onPointerCancel: endGroup, onKeyUp: endGroup };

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
        <div className={"grid gap-3" + (!showSplit ? " sm:grid-cols-2" : "")}>
          <figure hidden={showSplit}>
            <canvas ref={before} aria-label="Değiştirilmemiş önizleme" role="img" className="h-auto max-h-80 max-w-full rounded border border-cyan-950" />
            <figcaption className="mt-1 text-slate-300">Önce</figcaption>
          </figure>
          <figure>
            <canvas ref={after} aria-label={showClipping ? "Yeni renk kırpılması maskesi" : showDifference ? "Piksel farkı maskesi" : showSplit ? (activeReference ? "Sol: sabitlenen düzenleme, sağ: güncel düzenleme" : "Sol: önce, sağ: sonra") : "Düzenlenmiş önizleme"} role="img"
              className={"h-auto max-h-80 max-w-full rounded border border-cyan-950" + (showClipping || showDifference ? " bg-slate-950" : "")} />
            <figcaption className="mt-1 text-slate-300">{showClipping ? "Renk kırpılması" : showDifference ? "Fark görünümü" : showSplit ? "Önce ve sonra" : "Sonra"} · {source.width} × {source.height} piksel</figcaption>
          </figure>
        </div>
        <PhotoSplitControl show={showSplit} busy={busy} percent={splitPercent} onMove={setSplitPercent}
          pinned={Boolean(activeReference)} onToggle={show => setPreviewMode(show ? "split" : "edited")} />
        {showSplit && <PhotoReferenceControls busy={busy} pinned={Boolean(activeReference)} same={referenceChanges?.all === false}
          onPin={() => setReference({ source, settings })} onClear={() => setReference(null)} />}
        {showSplit && referenceChanges && <PhotoReferenceApplyControls
          busy={busy} changes={referenceChanges} onApply={takeReference} buttonClass={ctl} />}
        <PhotoDifferenceControl show={showDifference} busy={busy} stats={matchingComparison?.stats ?? null}
          onToggle={show => setPreviewMode(show ? "difference" : "edited")} />
        <PhotoClippingControl show={showClipping} busy={busy} stats={matchingComparison?.clipping ?? null}
          onToggle={show => setPreviewMode(show ? "clipping" : "edited")} />
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-cyan-200">Düzenleme araçları</legend>
          <label className="space-y-1">Renk tonu
            <select className="block w-full rounded border border-cyan-900 bg-slate-950 p-2" value={settings.mode}
              onChange={(event) => {
                const mode = event.currentTarget.value as PhotoMode;
                adjust(current => ({ ...current, mode }));
              }}>
              {modes.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          {([["brightness", "Parlaklık"], ["contrast", "Kontrast"]] as const).map(([field, label]) => (
            <label key={field}>{label}: {settings[field]}
              <input className="block w-full" type="range" min={-100} max={100} value={settings[field]}
                {...sliderEnd} onChange={(event) => {
                  const value = event.currentTarget.valueAsNumber;
                  adjust(current => ({ ...current, [field]: value }), field);
                }} />
            </label>
          ))}
        </fieldset>
        <fieldset disabled={busy} className="rounded border border-cyan-950 p-3">
          <legend className="px-1 text-cyan-200">Renk kanalı düzeltmesi</legend>
          <p>Her kaydırıcı yalnız kendi kanalını değiştirir. PNG kopyası güncel ayarları içerir; saydamlık ve kaynak dosya değişmez.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {([["red", "Kırmızı"], ["green", "Yeşil"], ["blue", "Mavi"]] as const).map(([field, label]) => (
              <label key={field}>{label}: {settings.channels?.[field] ?? 0}
                <input className="block w-full" type="range" min={-PHOTO_CHANNEL_LIMIT} max={PHOTO_CHANNEL_LIMIT}
                  value={settings.channels?.[field] ?? 0}
                  {...sliderEnd} onChange={(event) => {
                    const value = photoChannelOffset(event.currentTarget.valueAsNumber);
                    adjust(current => ({ ...current, channels: { ...(current.channels ?? DEFAULT_PHOTO_CHANNELS), [field]: value } }), "channel." + field);
                  }} />
              </label>
            ))}
          </div>
          <button type="button" className={ctl + " mt-3"} onClick={() =>
            adjust(current => ({ ...current, channels: DEFAULT_PHOTO_CHANNELS }))}>Yalnız renk kanallarını sıfırla</button>
        </fieldset>
        <fieldset disabled={busy} className="rounded border border-cyan-950 p-3">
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
                  {...sliderEnd} onChange={(event) => {
                    const value = event.currentTarget.valueAsNumber;
                    adjust(current => ({ ...current, softLight: { ...current.softLight, [field]: value } }), "softLight." + field);
                  }} />
              </label>
            ))}
          </div>
          <button type="button" className={ctl + " mt-3"} onClick={() =>
            adjust(current => ({ ...current, softLight: DEFAULT_SOFT_LIGHT }))}>Yalnız ışığı sıfırla</button>
        </fieldset>
        <PhotoAdjustmentHistoryControls undo={history.past.length > 0} redo={history.future.length > 0}
          busy={busy} onStep={step} buttonClass={ctl} />
        <div className="flex flex-wrap gap-2">
          <button className={ctl} type="button" disabled={busy} onClick={() => adjust(() => DEFAULT_PHOTO_ADJUSTMENTS)}>Ayarları sıfırla</button>
          <button type="button" className={ctl} onClick={preparePng} disabled={busy || Boolean(png)}>PNG kopyasını hazırla</button>
          {png?.blob && <button type="button" className={ctl} onClick={savePng} disabled={busy}>Hazırlanan PNG kopyasını indir</button>}
          {png && <button type="button" className={ctl} onClick={discardPng}>Hazırlanan kopyadan vazgeç</button>}
        </div>
        {png && <p role="status">{png.blob
          ? `${source.width} × ${source.height} piksel · ${new Intl.NumberFormat("tr-TR").format(png.blob.size)} bayt · Güncel düzenleme hazır.`
          : "Güncel düzenlemenin PNG kopyası hazırlanıyor…"}</p>}
      </>}
    </section>
  );
}
