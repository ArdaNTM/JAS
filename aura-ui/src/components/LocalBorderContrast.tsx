import { useState } from "react";
import { inspectBorderContrast } from "../image/localColorContrast";

const format = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rate = (n: number) => format.format(Math.floor(n * 100) / 100) + ":1";

type Colors = { border: string; inside: string; outside: string };

function BorderSample({ border, inside, outside }: Colors) {
  return <div aria-hidden="true" className="w-36 p-3" style={{ backgroundColor: outside }}>
    <div className="h-10" style={{ backgroundColor: inside, border: "4px solid " + border }} />
  </div>;
}

export function BorderContrastResult({ border, inside, outside }: Colors) {
  const result = inspectBorderContrast(border, inside, outside);
  if (!result) return <p role="status">Üç opak, altı haneli renk seç.</p>;
  const pair = (ratios: readonly [number, number]) => <>
    İç zemine karşı {rate(ratios[0])}, dış zemine karşı {rate(ratios[1])}.
  </>;
  return <div role="status" className="space-y-2">
    <p>{pair(result.ratios)}{" "}
      {result.passes ? "İki zemin de 3,00:1 eşiğini karşılıyor." : "En az bir zemin 3,00:1 eşiğinin altında."}</p>
    <BorderSample border={border} inside={inside} outside={outside} />
    {!result.passes && (result.suggestion ? <>
      <p>Tek çizgi için gri önerisi: <code>{result.suggestion.color}</code>. {pair(result.suggestion.ratios)}</p>
      <BorderSample border={result.suggestion.color} inside={inside} outside={outside} />
    </> : <p>Bu iki zemin için eşiği karşılayan tek bir gri bulunamadı. Zeminlerden birini veya işaretin biçimini değiştirip tekrar ölç.</p>)}
  </div>;
}

export default function LocalBorderContrast() {
  const [values, setValues] = useState<Colors>({ border: "#a9a9a9", inside: "#000000", outside: "#ffffff" });
  const [snapshot, setSnapshot] = useState<Colors | null>(null);
  return <details className="space-y-3 rounded border border-cyan-950 p-3">
    <summary className="cursor-pointer">Kenar işaretinin iki zemine karşı kontrastı</summary>
    <p>Bir sınır veya durum işaretinin hem iç hem dış zemine temas ettiği düz renk örneğini dene.
      Bu, gerçek bir sayfanın ya da odak göstergesinin erişilebilirlik onayı değildir.</p>
    <div className="flex flex-wrap gap-3">
      {([["border", "Kenar işaretinin rengi"], ["inside", "İç zemin"], ["outside", "Dış zemin"]] as const).map(([field, label]) =>
        <label key={field}>{label} <input type="color" value={values[field]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [field]: value }));
          setSnapshot(null);
        }} /></label>)}
    </div>
    <button className="astral-pill" type="button" onClick={() => setSnapshot(values)}>Kenar kontrastını ölç</button>
    {snapshot && <BorderContrastResult {...snapshot} />}
  </details>;
}
