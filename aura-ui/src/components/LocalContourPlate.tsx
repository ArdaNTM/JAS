import type { ReviewedTranscript } from "../voice/reviewTranscript";
import { applyContourSpeech, type ContourSpeechPreview } from "../spatial/contourSpeechReview";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import ContourSpeechReview from "./ContourSpeechReview";
import { reviewContourVertexCommand } from "../spatial/contourVertexCommand";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { makeContourPlate, reviewContourPlate, type ContourPlate } from "../spatial/localContourPlate";

import { applyContourVertex, contourDepthText, contourPointsText, reviewContourVertex, startContourRevision, stepContourRevision,
  type ContourRevision, type ContourVertexReview } from "../spatial/localContourRevision";
import { encodeContourProject, readContourProject, type LocalContourProject } from "../spatial/localContourProject";

const SAMPLE = "0; 0\n40; 0\n40; 30\n20; 12\n0; 30";
const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

function PlateOutline({ plate, vertex }: { plate: ContourPlate; vertex?: number }) {
  const xs = plate.points.map(p => p[0]), ys = plate.points.map(p => -p[1]);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const radius = Math.max(width, height) * 0.027;
  const selected = vertex === undefined ? undefined : plate.points[vertex];
  return <>
    <p>{plate.points.length} köşe · Alan: {format.format(plate.areaMm2)} mm² · Kalınlık: {format.format(plate.thickness / 100)} mm</p>
    <svg role="img" aria-label="Konturun üstten görünüşü" className="h-28 w-48"
      viewBox={`${left - radius} ${top - radius} ${width + 2 * radius} ${height + 2 * radius}`}>
      <polygon points={plate.points.map(([x, y]) => `${x},${-y}`).join(" ")} fill="#4b8af1" />
      {selected && <circle cx={selected[0]} cy={-selected[1]} r={radius} fill="#ffda74" stroke="#101c33" vectorEffect="non-scaling-stroke" />}
    </svg>
  </>;
}

type VertexControlProps = {
  plate: ContourPlate; vertex: number; vertexX: string; vertexY: string;
  vertexPreview: ContourVertexReview | null; revisionNote: string; canUndo: boolean; canRedo: boolean;
  onSelect: (i: number) => void; onX: (value: string) => void; onY: (value: string) => void;
  command?: string; commandError?: string; onCommand?: (value: string) => void; onCommandPreview?: () => void;
  onPreview: () => void; onAccept: () => void; onDiscard: () => void; onUndo: () => void; onRedo: () => void;
};

export function ContourVertexControls({ plate, vertex, vertexX, vertexY, vertexPreview, revisionNote, canUndo, canRedo,
  onSelect, onX, onY, onPreview, onAccept, onDiscard, onUndo, onRedo, command, commandError, onCommand, onCommandPreview }: VertexControlProps) {
  return <fieldset aria-label="Köşe konumunu düzenle" className="space-y-2">
    <legend>Köşe konumunu düzenle</legend>
    <p>Seçili köşe sarıyla gösterilir. Dosya değiştirildiğinde veya metin elle düzenlendiğinde köşe geçmişi sıfırlanır.</p>
    <label>Köşe <select value={vertex} onChange={event => onSelect(Number(event.currentTarget.value))}>
      {plate.points.map(([x, y], index) => <option key={index} value={index}>
        {index + 1}. köşe (X: {format.format(x / 100)} mm; Y: {format.format(y / 100)} mm)
      </option>)}
    </select></label>
    <label>X (mm) <input inputMode="decimal" maxLength={7} value={vertexX}
      onChange={event => onX(event.currentTarget.value)} /></label>
    <label>Y (mm) <input inputMode="decimal" maxLength={7} value={vertexY}
      onChange={event => onY(event.currentTarget.value)} /></label>
    <button type="button" className="astral-pill" onClick={onPreview}>Köşe değişikliğini önizle</button>
    {onCommand && onCommandPreview && <details>
      <summary>Türkçe komutla köşe konumu</summary>
      <p>Komutu yazabilir veya düzelttiğin metni yapıştırabilirsin. Örnek: “Seçili köşeyi X elli virgül yirmi beş Y otuz dört virgül yetmiş beş milimetreye taşı.”</p>
      <label>Köşe komutu <input value={command} onChange={event => onCommand(event.currentTarget.value)} maxLength={150} /></label>
      <button type="button" className="astral-pill" disabled={!command?.trim()} onClick={onCommandPreview}>Komutu önizle</button>
      {commandError && <p role="status">{commandError}</p>}
    </details>}
    {vertexPreview?.kind === "invalid" && <p role="status">Bu konum geçersiz. Koordinatları, köşe sırasını ve kesişen kenarları kontrol et.</p>}
    {vertexPreview?.kind === "unchanged" && <p role="status">Köşe zaten bu konumda.</p>}
    {vertexPreview?.kind === "ready" && <section aria-label="Uygulanmamış köşe önizlemesi">
      <p>Kontur henüz değişmedi. {vertexPreview.index + 1}. köşenin yeni konumu:
        {" "}X {format.format(vertexPreview.plate.points[vertexPreview.index][0] / 100)} mm,
        {" "}Y {format.format(vertexPreview.plate.points[vertexPreview.index][1] / 100)} mm.</p>
      <PlateOutline plate={vertexPreview.plate} vertex={vertexPreview.index} />
      <button type="button" className="astral-pill" onClick={onAccept}>Köşe değişikliğini uygula</button>
      <button type="button" className="astral-pill" onClick={onDiscard}>Önizlemeyi kapat</button>
    </section>}
    <button type="button" className="astral-pill" disabled={!canUndo}
      onClick={onUndo}>Köşe değişikliğini geri al</button>
    <button type="button" className="astral-pill" disabled={!canRedo}
      onClick={onRedo}>Köşe değişikliğini yeniden uygula</button>
    {revisionNote && <p role="status">{revisionNote}</p>}
  </fieldset>;
}

function saveLocalCopy(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export default function LocalContourPlate({ voiceSource, blocked = false }: {
  voiceSource?: ReviewedTranscript | null; blocked?: boolean;
}) {
  const studioVisible = useContext(DrawerImageVisibility);
  const [points, setPoints] = useState("");
  const [depth, setDepth] = useState("4");
  const [result, setResult] = useState<ReturnType<typeof reviewContourPlate> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const exportActive = useRef(false);
  const readGeneration = useRef(0);
  type ProjectReview = { job: number; loaded: LocalContourProject };
  const [project, setProject] = useState<ProjectReview | null>(null);
  const canUseProject = studioVisible && !blocked;
  const projectScope = useRef(false);
  const [opening, setOpening] = useState(false);
  const [projectError, setProjectError] = useState("");
  useLayoutEffect(() => () => { generation.current++; readGeneration.current++; }, []);
  useLayoutEffect(() => {
    projectScope.current = canUseProject;
    if (!canUseProject) { discardProject(); resetExport(); }
    return () => { projectScope.current = false; readGeneration.current++; generation.current++; };
  }, [canUseProject]);
  function discardProject() { readGeneration.current++; setProject(null); setOpening(false); setProjectError(""); }
  const revision = useRef<ContourRevision | null>(null);
  const [vertex, setVertex] = useState(0);
  const [vertexX, setVertexX] = useState("");
  const [vertexY, setVertexY] = useState("");
  const [vertexPreview, setVertexPreview] = useState<ContourVertexReview | null>(null);
  const [revisionNote, setRevisionNote] = useState("");
  const [vertexCommand, setVertexCommand] = useState("");
  const [commandError, setCommandError] = useState("");
  function resetCommand() { setVertexCommand(""); setCommandError(""); }
  function resetExport() { generation.current++; exportActive.current = false; setBusy(false); setFailed(false); }
  function clear() { discardProject(); resetExport(); revision.current = null; setResult(null);
    setVertex(0); setVertexX(""); setVertexY(""); setVertexPreview(null); setRevisionNote(""); resetCommand(); }
  function selectVertex(plate: ContourPlate, index: number) {
    setVertex(index);
    const [x, y] = plate.points[index].map(value => format.format(value / 100));
    setVertexX(x); setVertexY(y); setVertexPreview(null); setRevisionNote(""); resetCommand();
  }
  function initializeRevision(plate: ContourPlate) {
    revision.current = startContourRevision(plate); selectVertex(plate, 0);
  }
  function showRevision(next: ContourRevision, note: string) {
    discardProject(); resetExport(); revision.current = next;
    setPoints(contourPointsText(next.current)); setDepth(contourDepthText(next.current));
    setResult({ kind: "ready", plate: next.current });
    selectVertex(next.current, vertex); setRevisionNote(note);
  }
  function previewVertexCommand() {
    if (!revision.current) return;
    setVertexPreview(null); setRevisionNote(""); setCommandError("");
    const parsed = reviewContourVertexCommand(revision.current, vertex, vertexCommand);
    if (parsed.kind !== "coordinates") {
      setCommandError(parsed.kind === "target"
        ? "Komuttaki köşe seçili değil. Önce düzenleyeceğin köşeyi seç."
        : "Komutu örnekteki gibi X ve Y konumlarıyla, milimetre olarak yaz.");
      return;
    }
    setVertexX(parsed.x); setVertexY(parsed.y); setVertexPreview(parsed.review);
  }
  function acceptVertex() {
    const current = revision.current;
    if (!current || !vertexPreview) return;
    const next = applyContourVertex(current, vertexPreview);
    if (next !== current) showRevision(next, "Köşe konumu güncellendi.");
  }
  function applySpeechVertex(preview: ContourSpeechPreview): boolean {
    const current = revision.current;
    if (!current || !voiceSource || !studioVisible || blocked) return false;
    const next = applyContourSpeech({ base: current, index: vertex, source: voiceSource }, preview);
    if (next === current) return false;
    showRevision(next, "Ses metnindeki köşe değişikliği uygulandı.");
    return true;
  }
  function stepRevision(direction: "undo" | "redo") {
    const current = revision.current;
    if (!current) return;
    const next = stepContourRevision(current, direction);
    if (next !== current) showRevision(next, direction === "undo" ? "Köşe değişikliği geri alındı." : "Köşe değişikliği yeniden uygulandı.");
  }
  async function openProject(file: File) {
    if (!projectScope.current) return;
    discardProject();
    const job = ++readGeneration.current;
    setOpening(true);
    try {
      const loaded = await readContourProject(file);
      if (job === readGeneration.current && projectScope.current) setProject({ job, loaded });
    } catch (reason) {
      if (job === readGeneration.current) setProjectError(reason instanceof Error ? reason.message : "Kontur projesi açılamadı.");
    } finally { if (job === readGeneration.current) setOpening(false); }
  }
  function applyProject(review: ProjectReview) {
    if (!projectScope.current || review.job !== readGeneration.current) return;
    const { loaded } = review;
    clear(); setPoints(loaded.pointsText); setDepth(loaded.depthText);
    setResult({ kind: "ready", plate: loaded.plate }); initializeRevision(loaded.plate);
  }
  function saveProject() {
    if (!projectScope.current || result?.kind !== "ready" || revision.current?.current !== result.plate) return;
    try {
      const projectCopy = encodeContourProject(result.plate);
      saveLocalCopy(new Blob([projectCopy], { type: "application/json" }), "aura-dekoratif-kontur.json");
      setProjectError("");
    } catch { setProjectError("Kontur projesi indirilemedi."); }
  }
  async function save() {
    if (!projectScope.current || result?.kind !== "ready" ||
        revision.current?.current !== result.plate || exportActive.current) return;
    const job = ++generation.current;
    const currentJob = () => projectScope.current && job === generation.current;
    exportActive.current = true;
    setBusy(true); setFailed(false);
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!currentJob()) return;
      const bytes = await exportCreativeGlb(makeContourPlate(result.plate));
      if (!currentJob()) return;
      saveLocalCopy(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-dekoratif-plaka.glb");
    } catch { if (currentJob()) setFailed(true); }
    finally {
      if (currentJob()) { exportActive.current = false; setBusy(false); }
    }
  }
  return <section className="space-y-2 rounded border border-cyan-900 p-3" aria-label="Yerel dekoratif kontur">
    <h3 className="font-medium">Çizgilerden dekoratif plaka</h3>
    <p>Her satıra bir köşe yaz: X; Y (mm). 3–16 farklı köşe kullan. İlk köşeyi tekrarlama;
      son kenar kendiliğinden kapanır. Delikler ve kesişen kenarlar desteklenmez.</p>
    <button type="button" className="astral-pill" onClick={() => { clear(); setPoints(SAMPLE); }}>İçe çentikli örneği doldur</button>
    <label className="block">Kontur köşeleri (X; Y)
      <textarea className="block w-full" rows={5} maxLength={360} value={points}
        onChange={event => { clear(); setPoints(event.currentTarget.value); }} />
    </label>
    <label className="block">Plaka kalınlığı (1–40 mm)
      <input className="ml-2 w-24" inputMode="decimal" maxLength={6} value={depth}
        onChange={event => { clear(); setDepth(event.currentTarget.value); }} />
    </label>
    <button type="button" className="astral-pill" disabled={!points.trim() || busy}
      onClick={() => {
        clear();
        const reviewed = reviewContourPlate(points, depth);
        setResult(reviewed);
        if (reviewed.kind === "ready") initializeRevision(reviewed.plate);
      }}>Konturu önizle</button>
    {result && result.kind !== "ready" && <p role="status">{result.kind === "outline"
      ? "Kontur geçersiz: Kesişen, birbirine değen, yinelenen veya aynı doğrultuda art arda gelen köşeleri kontrol et."
      : result.kind === "thickness" ? "Kalınlık 1 ile 40 mm arasında olmalı."
      : "3–16 satır kullan ve her koordinatı −250 ile 250 mm arasında iki ondalık basamakla sınırla."}</p>}
    <label className="block">Yerel kontur projesini aç (JSON, en fazla 1 KiB)
      <input type="file" accept=".json,application/json" disabled={!canUseProject} onChange={event => {
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (selected) void openProject(selected);
      }} />
    </label>
    {opening && <p role="status">Kontur dosyası inceleniyor… <button type="button" className="astral-pill"
      onClick={discardProject}>İptal et</button></p>}
    {projectError && <p role="alert">{projectError}</p>}
    {project && canUseProject && <section aria-label="Açılan kontur projesi">
      <p>Dosya önizlemesi: Mevcut taslak değişmedi.</p>
      <PlateOutline plate={project.loaded.plate} />
      <button type="button" className="astral-pill" onClick={() => applyProject(project)}>{points.trim() ? "Mevcut taslağı bu dosyayla değiştir" : "Düzenlemek için taslağa al"}</button>
      <button type="button" className="astral-pill" onClick={discardProject}>Dosya önizlemesini kapat</button>
    </section>}
    {result?.kind === "ready" && <section aria-label="İncelenen plaka">
      <PlateOutline plate={result.plate} vertex={vertex} />
      <ContourVertexControls plate={result.plate} vertex={vertex} vertexX={vertexX} vertexY={vertexY}
        vertexPreview={vertexPreview} revisionNote={revisionNote}
        canUndo={Boolean(revision.current?.past.length)} canRedo={Boolean(revision.current?.future.length)}
        onSelect={index => selectVertex(result.plate, index)}
        onX={value => { setVertexX(value); setVertexPreview(null); setRevisionNote(""); resetCommand(); }}
        onY={value => { setVertexY(value); setVertexPreview(null); setRevisionNote(""); resetCommand(); }}
        onPreview={() => { if (revision.current) setVertexPreview(reviewContourVertex(revision.current, vertex, vertexX, vertexY)); }}
        command={vertexCommand} commandError={commandError}
        onCommand={value => { setVertexCommand(value); setCommandError(""); setVertexPreview(null); setRevisionNote(""); }}
        onCommandPreview={previewVertexCommand} onAccept={acceptVertex} onDiscard={() => setVertexPreview(null)}
        onUndo={() => stepRevision("undo")} onRedo={() => stepRevision("redo")} />
      {studioVisible && voiceSource && revision.current && <ContourSpeechReview key={vertex}
        scope={{ base: revision.current, index: vertex, source: voiceSource }}
        blocked={blocked} onApply={applySpeechVertex} />}
      <button type="button" className="astral-pill" disabled={busy || !canUseProject} onClick={() => void save()}>
        {busy ? "Plaka hazırlanıyor…" : "Plaka kopyasını GLB olarak indir"}
      </button>
      <button type="button" className="astral-pill" disabled={!canUseProject} onClick={saveProject}>Düzenlenebilir kontur projesini indir</button>
    </section>}
    {failed && <p role="alert">Plaka dosyası indirilemedi.</p>}
    <p>Temsili model. Fiziksel üretim veya baskıya uygunluk doğrulanmaz.</p>
  </section>;
}
