import { useState } from "react";
import type { EnvelopeMockup } from "../spatial/envelopeMockup";
import { inspectEnvelopePedestal, parsePedestalNumber, type PedestalReport } from "../spatial/envelopePedestal";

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
  const [result, setResult] = useState<PedestalReport | null>(null);
  const [invalid, setInvalid] = useState(false);
  return <section aria-label="Temsili kaide yerleşimi">
    <p>İki eksen hizalı kutunun ağ sınırlarını karşılaştırır. Kaide 5 mm yüksekliğindedir.
      Bu bir yük, denge veya üretim testi değildir; taslağı ve indirilen dosyayı değiştirmez.</p>
    <fieldset><legend>Yerleşim ölçüleri (mm)</legend>
      {(Object.keys(fields) as (keyof typeof fields)[]).map(field => <label key={field}>{fields[field]} (mm)
        <input type="text" inputMode="decimal" maxLength={10} value={values[field]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [field]: value })); setResult(null); setInvalid(false);
        }} />
      </label>)}
      <button type="button" className="astral-pill" onClick={() => {
        const { width, depth, x, z, lift } = values;
        const report = inspectEnvelopePedestal(draft, {
          width: parsePedestalNumber(width), depth: parsePedestalNumber(depth),
          x: parsePedestalNumber(x), z: parsePedestalNumber(z), lift: parsePedestalNumber(lift),
        });
        setResult(report); setInvalid(!report);
      }}>Yerleşimi kontrol et</button>
    </fieldset>
    {invalid && <p role="status">Kaide boyutları 1–10.000 mm, yatay kaydırma ±10.000 mm ve yükseklik farkı ±5.000 mm arasında olmalı.</p>}
    {result && <EnvelopePedestalResult result={result} />}
  </section>;
}
