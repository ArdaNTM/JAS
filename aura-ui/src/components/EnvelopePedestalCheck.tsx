import { useEffect, useRef, useState } from "react";
import type { EnvelopeMockup } from "../spatial/envelopeMockup";
import { inspectEnvelopePedestal, makePedestalAssembly, parsePedestalNumber, type PedestalReport, type Placement } from "../spatial/envelopePedestal";


const fields = {
  width: "Kaide genişliği", depth: "Kaide derinliği", x: "Yanal kaydırma (X)",
  z: "Boyuna kaydırma (Z)", lift: "Üst yüzeyden yükseklik (Y)",
} as const;
const format = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 3 });

export function EnvelopePedestalResult({ result }: { result: PedestalReport }) {
  const { plate, block, clearance, contact, overhang } = result;
  const left = Math.min(plate.left, block.left), right = Math.max(plate.right, block.right);
  const front = Math.min(plate.front, block.front), back = Math.max(plate.back, block.back);
  const scale = Math.min(296 / (right - left), 136 / (back - front));
  const sx = (x: number) => 160 + (x - (left + right) / 2) * scale;
  const sy = (z: number) => 80 + (z - (front + back) / 2) * scale;
  const contacts = { outside: "Üstten bakışta örtüşme yok", gap: "Üst yüzeyle arasında boşluk var",
    intersection: "Kutular dikeyde iç içe geçiyor", below: "Kutu kaidenin altında", level: "Kutu kaidenin üst yüzeyiyle aynı seviyede" };
  return <section aria-label="Kaide yerleşimi sonucu">
    <strong>{contacts[contact]}</strong>
    <p>Kaide üstü ile kutu altı arasındaki fark: {format(clearance)} mm.</p>
    <p>Kaide sınırını aşan mesafe (mm): sol {format(overhang.left)}, sağ {format(overhang.right)},
      ön {format(overhang.front)}, arka {format(overhang.back)}.</p>
    <svg viewBox="0 0 320 160" width="320" height="160" className="max-w-full" role="img"
      aria-label="Üstten görünüm: kaide dolu çizgi, kutu kesikli çizgi">
      {[plate, block].map((r, i) => <rect key={i} x={sx(r.left)} y={sy(r.front)}
        width={sx(r.right) - sx(r.left)} height={sy(r.back) - sy(r.front)}
        fill={i === 0 ? "#145781" : "none"} stroke={i === 0 ? "#92e3ef" : "#ffd785"}
        strokeDasharray={i === 0 ? undefined : "6 3"} />)}
    </svg>
  </section>;
}

export default function EnvelopePedestalCheck({ draft }: { draft: EnvelopeMockup }) {
  const [values, setValues] = useState({
    width: String(Math.round(Math.min(10000, draft.dimensionsMm.width + 10) * 1000) / 1000),
    depth: String(Math.round(Math.min(10000, draft.dimensionsMm.depth + 10) * 1000) / 1000), x: "0", z: "0", lift: "0",
  });
  const [review, setReview] = useState<{ report: PedestalReport; placement: Placement } | null>(null);
  const scope = useRef<HTMLElement>(null);
  const pending = useRef(false);
  const revision = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  useEffect(() => {
    const details = scope.current?.closest("details");
    if (!details) return;
    const discardClosedReview = () => {
      if (!details.open) {
        revision.current++;
        setReview(null);
        setExportMessage("");
      }
    };
    details.addEventListener("toggle", discardClosedReview);
    return () => { revision.current++; details.removeEventListener("toggle", discardClosedReview); };
  }, []);
  async function downloadAssembly() {
    const panel = scope.current;
    if (!review || !panel || pending.current || panel.closest("details:not([open])")) return;
    const run = revision.current;
    pending.current = true;
    setExporting(true);
    setExportMessage("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (run !== revision.current || !panel.isConnected || panel.closest("details:not([open])")) return;
      const meshes = makePedestalAssembly(draft, review.placement);
      if (!meshes) throw new Error();
      const bytes = await exportCreativeGlb(meshes.assembly);
      if (run !== revision.current || !panel.isConnected || panel.closest("details:not([open])")) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "aura-temsili-kutu-ve-kaide.glb";
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setExportMessage("İncelenen iki parçalı GLB indirmeye hazır.");
    } catch {
      if (run === revision.current && panel.isConnected) setExportMessage("Yerleşim dosyası hazırlanamadı.");
    } finally {
      pending.current = false;
      if (panel.isConnected) setExporting(false);
    }
  }
  const [invalid, setInvalid] = useState(false);
  return <section ref={scope} aria-label="Temsili kaide yerleşimi">
    <p>İki eksen hizalı kutunun ağ sınırlarını karşılaştırır. Kaide 5 mm yüksekliğindedir.
      Bu bir yük, denge veya üretim testi değildir; kaynak taslağı veya tek kutu dosyasını değiştirmez.</p>
    <fieldset><legend>Yerleşim ölçüleri (mm)</legend>
      {(Object.keys(fields) as (keyof typeof fields)[]).map(field => <label key={field}>{fields[field]} (mm)
        <input type="text" inputMode="decimal" maxLength={10} value={values[field]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [field]: value })); revision.current++; setReview(null); setInvalid(false); setExportMessage("");
        }} />
      </label>)}
      <button type="button" className="astral-pill" onClick={() => {
        const { width, depth, x, z, lift } = values;
        const placement = {
          width: parsePedestalNumber(width), depth: parsePedestalNumber(depth),
          x: parsePedestalNumber(x), z: parsePedestalNumber(z), lift: parsePedestalNumber(lift),
        };
        const report = inspectEnvelopePedestal(draft, placement);
        revision.current++;
        setReview(report ? { report, placement } : null); setInvalid(!report); setExportMessage("");
      }}>Yerleşimi kontrol et</button>
    </fieldset>
    {invalid && <p role="status">Kaide boyutları 1–10.000 mm, yatay kaydırma ±10.000 mm ve yükseklik farkı ±5.000 mm arasında olmalı.</p>}
    {review && <>
      <EnvelopePedestalResult result={review.report} />
      <button type="button" className="astral-pill" disabled={exporting} onClick={() => void downloadAssembly()}>
        {exporting ? "Yerleşim dosyası hazırlanıyor…" : "İncelenen kutu ve kaideyi GLB olarak indir"}
      </button>
    </>}
    {exportMessage && <p role="status">{exportMessage}</p>}
  </section>;
}
