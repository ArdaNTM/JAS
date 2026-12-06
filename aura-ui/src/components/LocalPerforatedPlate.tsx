import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { makePerforatedContourPlate, reviewPerforatedContourPlate, type PerforatedContourPlate } from "../spatial/localContourPlate";
import type { inspectPlateSurface } from "../spatial/plateSurfaceReport";
import { inspectPerforatedPlate } from "../spatial/perforatedPlateValidation";
import { encodePerforatedPlateProject, readPerforatedPlateProject, type LocalPerforatedProject } from "../spatial/perforatedPlateProject";

const labels = ["Dış sınır", "Birinci delik", "İkinci delik"] as const;
const sample = ["0; 0\n80; 0\n80; 50\n0; 50", "10; 10\n25; 10\n25; 20\n10; 20", "45; 20\n65; 20\n65; 30\n45; 30"] as const;
const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const errorText = {
  outer: "Dış sınırı kontrol et; üç ile on altı köşe ve kesişmeyen kenarlar gerekiyor.",
  "first-hole": "Birinci deliğin köşeleri geçerli bir çevrim oluşturmuyor.",
  "second-hole": "İkinci deliğin köşeleri geçerli bir çevrim oluşturmuyor.",
  placement: "Delikler dış sınırın tamamen içinde kalmalı; kenarlara veya birbirine değemez, iç içe geçemez.",
  thickness: "Kalınlık 1 ile 40 mm arasında olmalı.",
};

export function PlateSurfaceSummary({ report }: { report: ReturnType<typeof inspectPlateSurface> }) {
  if (!report) return <p role="status">Üçgen ağı incelenemedi; kopya oluşturulmadı.</p>;
  return <dl>
    <dt>İncelenen üçgen</dt><dd>{report.triangles}</dd>
    <dt>Hatalı normalli üçgen</dt><dd>{report.incorrectNormals}</dd>
    <dt>Sıfır alanlı üçgen</dt><dd>{report.zeroArea}</dd>
  </dl>;
}

function PlateSilhouette({ plate }: { plate: PerforatedContourPlate }) {
  const xs = plate.points.map(p => p[0]), ys = plate.points.map(p => -p[1]), x = Math.min(...xs), y = Math.min(...ys);
  const path = [plate.points, ...plate.holes].map(ring => "M" + ring.map(([a, b]) => `${a},${-b}`).join(" L") + "Z").join(" ");
  return <>
    <p>Delikler çıkarılınca ön yüz alanı: {format.format(plate.areaMm2)} mm².</p>
    <svg role="img" aria-label="İki açık deliği gösteren üst görünüş" className="h-28 w-48"
      viewBox={`${x} ${y} ${Math.max(...xs) - x} ${Math.max(...ys) - y}`}>
      <path d={path} fill="#4b8af1" fillRule="evenodd" />
    </svg>
  </>;
}

function saveLocalCopy(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export function PerforatedProjectPreview({ project, onApply, onDiscard }: {
  project: LocalPerforatedProject; onApply: () => void; onDiscard: () => void;
}) {
  return <section aria-label="Açılan delikli plaka projesi">
    <p>Dosya önizlemesi: Mevcut taslak değişmedi. Kalınlık: {project.depth} mm.</p>
    <PlateSilhouette plate={project.plate} />
    <PlateSurfaceSummary report={project.surface.report} />
    <button type="button" className="astral-pill" onClick={onApply}>Bu dosyayı düzenleme taslağına al</button>
    <button type="button" className="astral-pill" onClick={onDiscard}>Dosya önizlemesini kapat</button>
  </section>;
}

export default function LocalPerforatedPlate({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const details = useRef<HTMLDetailsElement>(null);
  const canAct = () => visible && !blocked && details.current?.isConnected && details.current.open;
  const [rings, setRings] = useState<readonly [string, string, string]>(() => ["", "", ""]);
  const [depth, setDepth] = useState("4");
  const [review, setReview] = useState<ReturnType<typeof reviewPerforatedContourPlate> | null>(null);
  const [report, setReport] = useState<ReturnType<typeof inspectPlateSurface>>(null);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const reading = useRef(0);
  const [project, setProject] = useState<{ job: number; loaded: LocalPerforatedProject } | null>(null);
  const [opening, setOpening] = useState(false);
  const [projectError, setProjectError] = useState("");
  useLayoutEffect(() => () => { revision.current++; reading.current++; }, []);
  useLayoutEffect(() => {
    if (!visible || blocked) clearReview();
  }, [visible, blocked]);
  function discardProject() { reading.current++; setProject(null); setOpening(false); setProjectError(""); }
  async function openProject(file: File) {
    if (!canAct()) return;
    discardProject();
    const job = ++reading.current;
    setOpening(true);
    try {
      const loaded = await readPerforatedPlateProject(file);
      if (job === reading.current) setProject({ job, loaded });
    } catch (reason) {
      if (job === reading.current) setProjectError(reason instanceof Error ? reason.message : "Plaka projesi açılamadı.");
    } finally { if (job === reading.current) setOpening(false); }
  }

  function clearReview() {
    revision.current++; discardProject();
    setReview(null); setReport(null); setClosed(false); setError(""); setBusy(false);
  }
  function inspect() {
    if (!canAct()) return;
    clearReview();
    const result = reviewPerforatedContourPlate(...rings, depth);
    setReview(result);
    if (result.kind !== "ready") return;
    try {
      const validated = inspectPerforatedPlate(result.plate);
      setReport(validated.report); setClosed(validated.closed);
    } catch { setError("Plakanın ağı oluşturulamadı."); }
  }
  const clean = review?.kind === "ready" && report && !report.zeroArea && !report.incorrectNormals && closed;
  async function save() {
    if (!canAct() || !clean || review?.kind !== "ready" || busy) return;
    const job = ++revision.current;
    setBusy(true); setError("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (job !== revision.current || !canAct()) return;
      const mesh = makePerforatedContourPlate(review.plate);
      try {
        const bytes = await exportCreativeGlb(mesh);
        if (job !== revision.current || !canAct()) return;
        saveLocalCopy(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-dekoratif-iki-delikli-plaka.glb");
      } finally { mesh.geometry.dispose(); mesh.material.dispose(); }
    } catch { if (job === revision.current) setError("Plaka kopyası indirilemedi."); }
    finally { if (job === revision.current) setBusy(false); }
  }
  function saveProject() {
    if (!canAct() || !clean || review?.kind !== "ready") return;
    try {
      const json = encodePerforatedPlateProject(review.plate);
      saveLocalCopy(new Blob([json], { type: "application/json" }), "aura-iki-delikli-plaka.json");
      setProjectError("");
    } catch { setProjectError("Düzenlenebilir plaka projesi indirilemedi."); }
  }
  return <details ref={details} className="space-y-2 rounded border border-cyan-900 p-3" onToggle={event => {
    if (!event.currentTarget.open) clearReview();
  }}>
    <summary className="cursor-pointer">İki delikli dekoratif plaka</summary>
    <fieldset className="space-y-2" disabled={!visible || blocked}>
    <p>Her çevrim için X; Y sırasıyla 3–16 köşe gir. Ölçüler milimetredir; ilk köşeyi tekrarlama.
      İki deliğin de dış sınırın içinde ayrı kalması gerekir.</p>
    <button type="button" className="astral-pill" onClick={() => { clearReview(); setRings(sample); }}>İki delikli örneği doldur</button>
    <div className="grid gap-2 sm:grid-cols-3">{labels.map((label, index) => <label key={label}>{label} köşeleri (X; Y)
      <textarea className="block w-full" rows={4} maxLength={360} value={rings[index]} onChange={event => {
        const rows: [string, string, string] = [...rings]; rows[index] = event.currentTarget.value;
        clearReview(); setRings(rows);
      }} />
    </label>)}</div>
    <label className="block">Kalınlık (1–40 mm)
      <input className="ml-2 w-24" inputMode="decimal" maxLength={6} value={depth}
        onChange={event => { clearReview(); setDepth(event.currentTarget.value); }} />
    </label>
    <button type="button" className="astral-pill" onClick={inspect} disabled={rings.some(ring => !ring.trim())}>
      Delikleri ve yüzeyi önizle
    </button>
    <label className="block">Yerel delikli plaka projesini aç (JSON, en fazla 2 KiB)
      <input type="file" accept=".json,application/json" onChange={event => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (picked) void openProject(picked);
      }} />
    </label>
    {opening && <p role="status">Plaka dosyası inceleniyor… <button type="button" className="astral-pill"
      onClick={discardProject}>İptal et</button></p>}
    {projectError && <p role="alert">{projectError}</p>}
    {project && <PerforatedProjectPreview project={project.loaded} onDiscard={discardProject} onApply={() => {
      if (project.job !== reading.current || !canAct()) return;
      const { loaded } = project;
      clearReview(); setRings(loaded.rings); setDepth(loaded.depth);
      setReview({ kind: "ready", plate: loaded.plate });
      setReport(loaded.surface.report); setClosed(loaded.surface.closed);
    }} />}
    {review?.kind !== undefined && review.kind !== "ready" && <p role="status">{errorText[review.kind]}</p>}
    {review?.kind === "ready" && <section aria-label="İncelenen iki delikli plaka">
        <PlateSilhouette plate={review.plate} />
        <PlateSurfaceSummary report={report} />
        {report && <p role="status">{closed ? "Açık veya uyumsuz kenar bulunmadı."
          : "Kenar bağlantısı kapalı değil; kopya oluşturulmadı."}</p>}
        {clean && <button type="button" className="astral-pill" disabled={busy} onClick={() => void save()}>
          {busy ? "Plaka hazırlanıyor…" : "İki delikli plaka kopyasını GLB olarak indir"}
        </button>}
        {clean && <button type="button" className="astral-pill" onClick={saveProject}>Düzenlenebilir delikli plaka projesini indir</button>}
      </section>}
    {error && <p role="alert">{error}</p>}
    </fieldset>
    <p>Temsili yüzey denetimi; fiziksel baskı, malzeme dayanımı veya üretim onayı değildir.</p>
  </details>;
}
