import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { measureFrontSilhouette, parseSilhouetteScale, readSilhouettePng, reconstructSilhouettes, SILHOUETTE_VIEWS, silhouetteLayer,
  trimSilhouetteVolume, type Silhouettes, type SilhouetteView, type SilhouetteVolume, type VolumeResult } from "../spatial/orthographicSilhouette";

import { readSilhouetteProject, serializeSilhouetteProject, SILHOUETTE_PROJECT_FILENAME,
  type SilhouetteProject } from "../spatial/silhouetteVolumeProject";

const label = { front: "Ön (X ve Y)", side: "Yan (Z ve Y)", top: "Üst (X ve Z)" };
const errors: Record<Exclude<VolumeResult["kind"], "ready">, string> = {
  invalid: "Üç silüeti seç ve ortak piksel ölçüsünü kontrol et.",
  grid: "Görünüşlerin ortak eksenlerindeki piksel sayıları uyuşmuyor.",
  inconsistent: "Silüetler aynı hacimle yeniden oluşturulamıyor. Eksen yönünü ve hizayı kontrol et.",
};
type Sources = Partial<Silhouettes>;
type ImportReview = { project: SilhouetteProject; baseline: number };

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export default function LocalSilhouetteVolume() {
  const visible = useContext(DrawerImageVisibility);
  const active = useRef(false);
  const panel = useRef<HTMLDetailsElement>(null);
  const mayEdit = () => active.current && panel.current?.open === true;
  const reads = useRef<Partial<Record<SilhouetteView, AbortController>>>({});
  const revision = useRef(0);
  const exportToken = useRef<object | null>(null);
  const reviewed = useRef<VolumeResult | null>(null);
  const applied = useRef<SilhouetteVolume | null>(null);
  const appliedCut = useRef(0);
  const projectRead = useRef<AbortController | null>(null);
  const pendingImport = useRef<ImportReview | null>(null);
  const [masks, setMasks] = useState<Sources>({});
  const [loading, setLoading] = useState<Partial<Record<SilhouetteView, boolean>>>({});
  const [cell, setCell] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [outcome, setOutcome] = useState<VolumeResult | null>(null);
  const [volume, setVolume] = useState<SilhouetteVolume | null>(null);
  const [layer, setLayer] = useState(0);
  const [trim, setTrim] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importReview, setImportReview] = useState<ImportReview | null>(null);
  const [frontQuestion, setFrontQuestion] = useState<"dimensions" | "rear">("dimensions");
  const [frontReview, setFrontReview] = useState<{
    view: typeof frontQuestion;
    report: NonNullable<ReturnType<typeof measureFrontSilhouette>>;
  } | null>(null);

  function cancelReads() {
    Object.values(reads.current).forEach(read => read?.abort());
    reads.current = {};
  }
  useLayoutEffect(() => {
    active.current = visible;
    if (!visible) {
      cancelReads();
      clearImport();
      setLoading({});
      setBusy(false);
      setFrontReview(null);
    }
    return () => {
      active.current = false;
      ++revision.current;
      cancelReads();
      projectRead.current?.abort();
      projectRead.current = null;
      pendingImport.current = null;
      exportToken.current = null;
    };
  }, [visible]);

  function clearImport() {
    projectRead.current?.abort();
    projectRead.current = null;
    pendingImport.current = null;
    setImporting(false);
    setImportReview(null);
  }

  function beginRevision() {
    ++revision.current;
    clearImport();
  }


  function invalidate() {
    beginRevision();
    setFrontReview(null);
    appliedCut.current = 0;
    reviewed.current = null;
    applied.current = null;
    setOutcome(null);
    setVolume(null);
    setMessage("");
  }

  async function pick(view: SilhouetteView, file: File | undefined) {
    if (!mayEdit()) return;
    reads.current[view]?.abort();
    delete reads.current[view];
    invalidate();
    setMasks(value => ({ ...value, [view]: undefined }));
    setLoading(value => ({ ...value, [view]: Boolean(file) }));
    if (!file) return;
    const token = new AbortController();
    reads.current[view] = token;
    const result = await readSilhouettePng(file, token.signal);
    if (!mayEdit() || reads.current[view] !== token || token.signal.aborted) return;
    delete reads.current[view];
    setLoading(value => ({ ...value, [view]: false }));
    if (result.kind === "ready") setMasks(value => ({ ...value, [view]: result.mask }));
    else setMessage(`${label[view]}: 2–24 piksel kenarlı, saydam zeminli ve yarı saydam piksel içermeyen PNG seç.`);
  }

  async function pickProject(file: File | undefined) {
    if (!mayEdit()) return;
    clearImport();
    setMessage("");
    if (!file || Object.values(reads.current).some(Boolean)) return;
    const token = new AbortController(), baseline = revision.current;
    projectRead.current = token;
    setImporting(true);
    const result = await readSilhouetteProject(file, token.signal);
    if (!mayEdit() || projectRead.current !== token || baseline !== revision.current) return;
    projectRead.current = null;
    setImporting(false);
    if (result.kind === "ready") {
      const shown = { project: result.project, baseline };
      pendingImport.current = shown;
      setImportReview(shown);
    } else setMessage("Bu dosya geçerli bir üç silüet projesi değil veya 3 KB sınırını aşıyor.");
  }

  function openProject(review: ImportReview) {
    if (!mayEdit() || pendingImport.current !== review || review.baseline !== revision.current) return;
    const { project } = review;
    beginRevision();
    setFrontReview(null);
    const next = { kind: "ready" as const, volume: project.original };
    reviewed.current = next;
    applied.current = project.applied;
    appliedCut.current = project.cutLayers;
    setMasks(project.sources);
    setLoading({});
    setCell(String(project.cellMm).replace(".", ","));
    setAgreed(true);
    setOutcome(next);
    setVolume(project.applied);
    setLayer(0);
    setTrim(project.cutLayers);
    setMessage("Yerel proje açıldı. Uygulanan kesim ve üç kaynak silüet geri yüklendi.");
  }

  function saveProject(model: SilhouetteVolume) {
    if (!mayEdit() || applied.current !== model) return;
    const text = serializeSilhouetteProject(masks, model.cellMm, appliedCut.current);
    if (!text) { setMessage("Silüet projesi kaydedilemedi."); return; }
    try { download(new Blob([text], { type: "application/json" }), SILHOUETTE_PROJECT_FILENAME); }
    catch { setMessage("Silüet projesi kaydedilemedi."); }
  }

  async function save(model: SilhouetteVolume) {
    if (!mayEdit() || model !== applied.current || exportToken.current) return;
    const expected = revision.current, token = {};
    exportToken.current = token;
    setBusy(true);
    setMessage("");
    const current = () => mayEdit() && expected === revision.current && applied.current === model;
    try {
      const [{ makeSilhouetteVolumeMesh }, { exportCreativeGlb, GLB_MEDIA_TYPE }] = await Promise.all([
        import("../spatial/silhouetteVolumeMesh"), import("./creativeGlb"),
      ]);
      if (!current()) return;
      const bytes = await exportCreativeGlb(makeSilhouetteVolumeMesh(model));
      if (!current()) return;
      download(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-uc-siluet-taslagi.glb");
    } catch { if (current()) setMessage("Hacim GLB olarak kaydedilemedi."); }
    finally {
      if (exportToken.current === token) {
        exportToken.current = null;
        if (panel.current) setBusy(false);
      }
    }
  }

  const renderRevision = revision.current;
  const fmt = (mm: number) => mm.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
  return <details ref={panel} className="astral-card" onToggle={event => {
    if (event.currentTarget.open) return;
    cancelReads(); invalidate();
    setMasks({}); setLoading({}); setAgreed(false); setCell("");
  }}>
    <summary>Üç silüetten yaklaşık 3B hacim</summary>
    <p>Aynı nesnenin hizalı ve perspektifsiz ön, yan ve üst görünüşlerini kullan.
      Her PNG’de nesne tam opak, arka plan saydam olmalı; bir piksel bir küp hücreyi temsil eder.
      Ön ve yanda yukarı yönü aynı tut; yanda soldan sağa yön, üst görünüşte yukarıdan aşağıyla eşleşir.</p>
    <p>Her kenar 2–24 piksel olabilir. Dosyalar yerel işlenir. Kamera açısı ve ölçek otomatik bulunmaz.
      Arkada kalan yüzeyler ve iç boşluklar bilinmez. Bu yaklaşık hacim üretim ya da baskı doğrulaması değildir.</p>
    <div>{SILHOUETTE_VIEWS.map(view => <div key={view}>
      <label>{label[view]} silüeti
        <input type="file" accept=".png,image/png" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void pick(view, file);
        }} />
      </label>
      {loading[view] ? <p role="status">Silüet okunuyor…</p> : masks[view] && <p>{masks[view]?.width} × {masks[view]?.height} piksel yüklendi.</p>}
    </div>)}</div>
    <label>Yerel silüet projesini seç
      <input type="file" accept=".json,application/json" disabled={Object.values(loading).some(Boolean)}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void pickProject(file);
        }} />
    </label>
    {importing && <p role="status">Silüet projesi okunuyor…</p>}
    {importReview && <div aria-label="Silüet projesi önizlemesi">
      <p role="status">Dosya önizlemesi: {importReview.project.applied.filled.length} dolu hücre,
        { " " }piksel başına {importReview.project.cellMm.toLocaleString("tr-TR")} mm,
        { " " }alttan başlayarak {importReview.project.cutLayers} katman korunacak. Açık model henüz değişmedi.</p>
      <button type="button" className="astral-pill" onClick={() => openProject(importReview)}>Bu silüet projesini aç</button>
      <button type="button" className="astral-pill" onClick={() => { if (pendingImport.current === importReview) clearImport(); }}>Dosya önizlemesini iptal et</button>
    </div>}
    <label>Ortak piksel ölçüsü (mm)
      <input type="text" inputMode="decimal" maxLength={5} value={cell} onChange={event => {
        if (!mayEdit()) return;
        setCell(event.currentTarget.value); invalidate();
      }} />
    </label>
    <fieldset aria-label="Tek ön görünüşü incele">
      <legend>Tek ön silüette hangi ölçüler biliniyor?</legend>
      <label>Ölçü sorusu
        <select value={frontQuestion} onChange={event => {
          if (!mayEdit()) return;
          setFrontQuestion(event.currentTarget.value === "rear" ? "rear" : "dimensions");
          setFrontReview(null);
        }}>
          <option value="dimensions">Önden görünen genişlik ve yükseklik</option>
          <option value="rear">Arka yüz ölçüsü ve derinlik</option>
        </select>
      </label>
      <button type="button" className="astral-pill" disabled={!masks.front || loading.front} onClick={() => {
        if (!mayEdit() || renderRevision !== revision.current || reads.current.front) return;
        const report = measureFrontSilhouette(masks.front, parseSilhouetteScale(cell));
        if (report) setFrontReview({ view: frontQuestion, report });
      }}>Yalnız ön silüeti incele</button>
      {visible && frontReview && <div role="status">
        {frontReview.view === "rear" && <p>Arka yüz ölçüsünü tek ön silüetten veremem. Derinlik de bu görünüşte ölçülemez.</p>}
        <p>Kaynak: seçtiğin Ön (X ve Y) silüeti. Saydam kenarlar ölçüye dahil değil.</p>
        <p>Önden görünen sınır: {frontReview.report.pixels.width} × {frontReview.report.pixels.height} piksel
          {frontReview.report.projectedMm && frontReview.report.scaleMmPerPixel !== null
            ? <>; {fmt(frontReview.report.projectedMm.width)} × {fmt(frontReview.report.projectedMm.height)} mm
              (belirttiğin piksel başına {fmt(frontReview.report.scaleMmPerPixel)} mm ile).</>
            : <>. Geçerli ölçek olmadığından milimetre ölçüsü verilmedi.</>}</p>
        <p>Bu iki boyutlu izdüşümdür. Görünmeyen arka yüz ve derinlik için ölçü ya da 3B model üretilmedi.</p>
      </div>}
    </fieldset>
    <label><input type="checkbox" checked={agreed} onChange={event => {
      if (!mayEdit()) return;
      setAgreed(event.currentTarget.checked); invalidate();
    }} /> Görünüşleri aynı başlangıca, eksen yönlerine ve ölçeğe göre hazırladım.</label>
    <button type="button" className="astral-pill" disabled={!agreed || Object.values(loading).some(Boolean)} onClick={() => {
      if (!mayEdit() || !agreed || Object.values(reads.current).some(Boolean)) return;
      invalidate();
      const next = reconstructSilhouettes(masks, parseSilhouetteScale(cell));
      reviewed.current = next;
      setOutcome(next);
    }}>Yaklaşık hacmi önizle</button>
    {outcome && outcome.kind !== "ready" && <p role="status">{errors[outcome.kind]}</p>}
    {outcome?.kind === "ready" && <>
      <p role="status">{outcome.volume.filled.length} dolu hücre. Ölçek: senin belirttiğin piksel başına {outcome.volume.cellMm.toLocaleString("tr-TR")} mm.
        Üç silüetle uyumlu en geniş hücre kümesi. Girintiler ve iç boşluklar kesin değildir.</p>
      {!volume && <button type="button" className="astral-pill" onClick={() => {
        if (!mayEdit() || reviewed.current !== outcome || applied.current) return;
        beginRevision();
        appliedCut.current = outcome.volume.height;
        applied.current = outcome.volume;
        setVolume(outcome.volume); setLayer(0); setTrim(outcome.volume.height);
      }}>Hacmi düzenlemeye aç</button>}
    </>}
    {volume && outcome?.kind === "ready" && <section aria-label="Yaklaşık hacim düzenleme">
      <p>Hacimde {volume.filled.length} dolu hücre var.</p>
      <label>Yükseklik katmanı: {layer + 1}
        <input type="range" min={0} max={volume.height - 1} value={layer} onChange={event => { if (mayEdit()) setLayer(Number(event.currentTarget.value)); }} />
      </label>
      <svg viewBox={`0 0 ${volume.width} ${volume.depth}`} width="192" height="128" role="img" aria-label="Seçili katmanın yukarıdan görünüşü">
        <rect width={volume.width} height={volume.depth} fill="#172334" />
        {silhouetteLayer(volume, layer).map(({ x, z }) => <rect key={`${x}:${z}`} x={x} y={z} width="1" height="1" fill="#6ec2ed" />)}
      </svg>
      <label>Alttan başlayarak kalacak katman sayısı: {trim}
        <input type="range" min={1} max={volume.height} value={trim} onChange={event => { if (mayEdit()) setTrim(Number(event.currentTarget.value)); }} />
      </label>
      <button type="button" className="astral-pill" onClick={() => {
        if (!mayEdit() || reviewed.current !== outcome || applied.current !== volume) return;
        const next = trimSilhouetteVolume(outcome.volume, trim);
        if (!next) { setMessage("Bu kesim hacmi boş bırakır."); return; }
        beginRevision();
        appliedCut.current = trim;
        applied.current = next;
        setVolume(next); setMessage("");
      }}>Üst katman kesimini uygula</button>
      <button type="button" className="astral-pill" onClick={() => {
        if (!mayEdit() || reviewed.current !== outcome || applied.current !== volume) return;
        beginRevision();
        appliedCut.current = outcome.volume.height;
        applied.current = outcome.volume;
        setVolume(outcome.volume); setTrim(outcome.volume.height); setMessage("");
      }}>İlk hacme dön</button>
      <button type="button" className="astral-pill" onClick={() => saveProject(volume)}>Düzenlenebilir silüet projesini indir</button>
      <p>Proje dosyası üç ikili silüeti, ortak piksel ölçüsünü ve uygulanan kesimi içerir. Kaynak PNG, dosya adı ve işlem geçmişi içermez.</p>
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void save(volume)}>Düzenlenen hacmi GLB olarak indir</button>
    </section>}
    {message && <p role="status">{message}</p>}
  </details>;
}
