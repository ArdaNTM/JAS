import { useContext, useState } from "react";
import { parseFurnitureOffset, reviewFurnitureContact } from "../spatial/furnitureContact";
import { DrawerImageVisibility } from "./drawerImageVisibility";

const number = (value: number) => (Math.abs(value) < .0000001 ? 0 : value)
  .toLocaleString("tr-TR", { maximumFractionDigits: 4 });

export function FurnitureContactReading({ report }: {
  report: NonNullable<ReturnType<typeof reviewFurnitureContact>>;
}) {
  const status = { gap: "Boşluk", contact: "Temas", overlap: "Çakışma" }[report.state];
  return <div role="status">
    <strong>{status}</strong>
    <p>İşaretli yatay uzaklık: {number(report.distance)} model birimi. Temas toleransı: ±{number(report.tolerance)} model birimi.</p>
    <svg viewBox="-35 0 165 44" role="img" aria-label="Kürsülerin yatay kesiti">
      {report.spans.map(([left, right], index) => <rect key={index}
        x={left * 100} y={6} width={(right - left) * 100} height={30}
        fill={index ? "#99713e" : "#3e6e9a"} fillOpacity={.65} stroke="currentColor" />)}
    </svg>
  </div>;
}

export default function LocalFurnitureContact({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const [value, setValue] = useState("0");
  const [result, setResult] = useState<ReturnType<typeof reviewFurnitureContact>>(null);
  const [invalid, setInvalid] = useState(false);
  return <details>
    <summary>İki kürsünün temasını ölç</summary>
    <p>Yalnız bu iki temsili, eksenlere paralel model ölçülür. Dayanım veya hareket hesaplanmaz.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (blocked || !visible) return;
      const offset = parseFurnitureOffset(value);
      setResult(offset === null ? null : reviewFurnitureContact(offset));
      setInvalid(offset === null);
    }}>
      <label>Sağ kürsünün yatay ayarı (model birimi)
        <input type="text" inputMode="decimal" maxLength={32} value={value} disabled={blocked}
          onChange={event => { setValue(event.target.value); setResult(null); setInvalid(false); }} />
      </label>
      <button type="submit" disabled={blocked}>Temas ölçümünü yap</button>
    </form>
    {visible && invalid && <p role="status">−0,25 ile 0,50 arasında, en çok üç ondalık basamaklı bir değer yaz.</p>}
    {visible && result && <FurnitureContactReading report={result} />}
  </details>;
}
