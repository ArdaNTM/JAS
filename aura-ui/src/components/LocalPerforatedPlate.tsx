import { Group } from "three";
import { reviewCreativePartMesh } from "./creativeMeshReview";
import { useEffect, useRef, useState } from "react";
import { makePerforatedContourPlate, reviewPerforatedContourPlate } from "../spatial/localContourPlate";
import { inspectPlateSurface } from "../spatial/plateSurfaceReport";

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

export default function LocalPerforatedPlate() {
  const [rings, setRings] = useState<readonly [string, string, string]>(() => ["", "", ""]);
  const [depth, setDepth] = useState("4");
  const [review, setReview] = useState<ReturnType<typeof reviewPerforatedContourPlate> | null>(null);
  const [report, setReport] = useState<ReturnType<typeof inspectPlateSurface>>(null);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  useEffect(() => () => { revision.current++; }, []);

  function clearReview() {
    revision.current++;
    setReview(null); setReport(null); setClosed(false); setError(""); setBusy(false);
  }
  function inspect() {
    clearReview();
    const result = reviewPerforatedContourPlate(...rings, depth);
    setReview(result);
    if (result.kind !== "ready") return;
    try {
      const mesh = makePerforatedContourPlate(result.plate);
      try {
        setReport(inspectPlateSurface(mesh.geometry));
        const topology = reviewCreativePartMesh(new Group().add(mesh), mesh.name);
        setClosed(topology.status === "measured" && !topology.open && !topology.overShared &&
          !topology.sameWinding && !topology.collapsed && !topology.invalid);
      } finally { mesh.geometry.dispose(); mesh.material.dispose(); }
    } catch { setError("Plakanın ağı oluşturulamadı."); }
  }
  const clean = review?.kind === "ready" && report && !report.zeroArea && !report.incorrectNormals && closed;
  async function save() {
    if (!clean || review?.kind !== "ready" || busy) return;
    const job = ++revision.current;
    setBusy(true); setError("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (job !== revision.current) return;
      const mesh = makePerforatedContourPlate(review.plate);
      try {
        const bytes = await exportCreativeGlb(mesh);
        if (job !== revision.current) return;
        const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
        try {
          const link = document.createElement("a");
          link.href = url; link.download = "aura-dekoratif-iki-delikli-plaka.glb"; link.click();
        } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      } finally { mesh.geometry.dispose(); mesh.material.dispose(); }
    } catch { if (job === revision.current) setError("Plaka kopyası indirilemedi."); }
    finally { if (job === revision.current) setBusy(false); }
  }
  return <details className="space-y-2 rounded border border-cyan-900 p-3" onToggle={event => {
    if (!event.currentTarget.open) clearReview();
  }}>
    <summary className="cursor-pointer">İki delikli dekoratif plaka</summary>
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
    {review?.kind !== undefined && review.kind !== "ready" && <p role="status">{errorText[review.kind]}</p>}
    {review?.kind === "ready" && (() => {
      const { plate } = review;
      const xs = plate.points.map(p => p[0]), ys = plate.points.map(p => -p[1]), x = Math.min(...xs), y = Math.min(...ys);
      const path = [plate.points, ...plate.holes].map(ring => "M" + ring.map(([a, b]) => `${a},${-b}`).join(" L") + "Z").join(" ");
      return <section aria-label="İncelenen iki delikli plaka">
        <p>Delikler çıkarılınca ön yüz alanı: {format.format(plate.areaMm2)} mm².</p>
        <svg role="img" aria-label="İki açık deliği gösteren üst görünüş" className="h-28 w-48"
          viewBox={`${x} ${y} ${Math.max(...xs) - x} ${Math.max(...ys) - y}`}>
          <path d={path} fill="#4b8af1" fillRule="evenodd" />
        </svg>
        <PlateSurfaceSummary report={report} />
        {report && <p role="status">{closed ? "Açık veya uyumsuz kenar bulunmadı."
          : "Kenar bağlantısı kapalı değil; kopya oluşturulmadı."}</p>}
        {clean && <button type="button" className="astral-pill" disabled={busy} onClick={() => void save()}>
          {busy ? "Plaka hazırlanıyor…" : "İki delikli plaka kopyasını GLB olarak indir"}
        </button>}
      </section>;
    })()}
    {error && <p role="alert">{error}</p>}
    <p>Temsili yüzey denetimi; fiziksel baskı, malzeme dayanımı veya üretim onayı değildir.</p>
  </details>;
}
