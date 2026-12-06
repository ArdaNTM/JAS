import { useEffect, useRef, useState } from "react";
import { makeContourPlate, reviewContourPlate, type ContourPlate } from "../spatial/localContourPlate";

import { encodeContourProject, readContourProject, type LocalContourProject } from "../spatial/localContourProject";

const SAMPLE = "0; 0\n40; 0\n40; 30\n20; 12\n0; 30";
const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

function PlateOutline({ plate }: { plate: ContourPlate }) {
  const xs = plate.points.map(p => p[0]), ys = plate.points.map(p => -p[1]);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  return <>
    <p>{plate.points.length} köşe · Alan: {format.format(plate.areaMm2)} mm² · Kalınlık: {format.format(plate.thickness / 100)} mm</p>
    <svg role="img" aria-label="Konturun üstten görünüşü" className="h-28 w-48"
      viewBox={`${left} ${top} ${width} ${height}`}>
      <polygon points={plate.points.map(([x, y]) => `${x},${-y}`).join(" ")} fill="#4b8af1" />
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

export default function LocalContourPlate() {
  const [points, setPoints] = useState("");
  const [depth, setDepth] = useState("4");
  const [result, setResult] = useState<ReturnType<typeof reviewContourPlate> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const readGeneration = useRef(0);
  const [project, setProject] = useState<LocalContourProject | null>(null);
  const [opening, setOpening] = useState(false);
  const [projectError, setProjectError] = useState("");
  useEffect(() => () => { generation.current++; readGeneration.current++; }, []);
  function discardProject() { readGeneration.current++; setProject(null); setOpening(false); setProjectError(""); }
  function clear() { discardProject(); generation.current++; setResult(null); setBusy(false); setFailed(false); }
  async function openProject(file: File) {
    discardProject();
    const job = ++readGeneration.current;
    setOpening(true);
    try {
      const loaded = await readContourProject(file);
      if (job === readGeneration.current) setProject(loaded);
    } catch (reason) {
      if (job === readGeneration.current) setProjectError(reason instanceof Error ? reason.message : "Kontur projesi açılamadı.");
    } finally { if (job === readGeneration.current) setOpening(false); }
  }
  function saveProject() {
    if (result?.kind !== "ready") return;
    try {
      const projectCopy = encodeContourProject(result.plate);
      saveLocalCopy(new Blob([projectCopy], { type: "application/json" }), "aura-dekoratif-kontur.json");
      setProjectError("");
    } catch { setProjectError("Kontur projesi indirilemedi."); }
  }
  async function save() {
    if (result?.kind !== "ready" || busy) return;
    const job = ++generation.current;
    setBusy(true); setFailed(false);
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (job !== generation.current) return;
      const model = makeContourPlate(result.plate);
      try {
        const bytes = await exportCreativeGlb(model);
        if (job !== generation.current) return;
        saveLocalCopy(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-dekoratif-plaka.glb");
      } finally { model.geometry.dispose(); model.material.dispose(); }
    } catch { if (job === generation.current) setFailed(true); }
    finally { if (job === generation.current) setBusy(false); }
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
      onClick={() => { clear(); setResult(reviewContourPlate(points, depth)); }}>Konturu önizle</button>
    {result && result.kind !== "ready" && <p role="status">{result.kind === "outline"
      ? "Kontur geçersiz: Kesişen, birbirine değen, yinelenen veya aynı doğrultuda art arda gelen köşeleri kontrol et."
      : result.kind === "thickness" ? "Kalınlık 1 ile 40 mm arasında olmalı."
      : "3–16 satır kullan ve her koordinatı −250 ile 250 mm arasında iki ondalık basamakla sınırla."}</p>}
    <label className="block">Yerel kontur projesini aç (JSON, en fazla 1 KiB)
      <input type="file" accept=".json,application/json" onChange={event => {
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (selected) void openProject(selected);
      }} />
    </label>
    {opening && <p role="status">Kontur dosyası inceleniyor… <button type="button" className="astral-pill"
      onClick={discardProject}>İptal et</button></p>}
    {projectError && <p role="alert">{projectError}</p>}
    {project && <section aria-label="Açılan kontur projesi">
      <p>Dosya önizlemesi: Mevcut taslak değişmedi.</p>
      <PlateOutline plate={project.plate} />
      <button type="button" className="astral-pill" onClick={() => {
        clear(); setPoints(project.pointsText); setDepth(project.depthText);
        setResult({ kind: "ready", plate: project.plate });
      }}>{points.trim() ? "Mevcut taslağı bu dosyayla değiştir" : "Düzenlemek için taslağa al"}</button>
      <button type="button" className="astral-pill" onClick={discardProject}>Dosya önizlemesini kapat</button>
    </section>}
    {result?.kind === "ready" && <section aria-label="İncelenen plaka">
      <PlateOutline plate={result.plate} />
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void save()}>
        {busy ? "Plaka hazırlanıyor…" : "Plaka kopyasını GLB olarak indir"}
      </button>
      <button type="button" className="astral-pill" onClick={saveProject}>Düzenlenebilir kontur projesini indir</button>
    </section>}
    {failed && <p role="alert">Plaka dosyası indirilemedi.</p>}
    <p>Temsili model. Fiziksel üretim veya baskıya uygunluk doğrulanmaz.</p>
  </section>;
}
