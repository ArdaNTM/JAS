import { useState } from "react";
import { inspectColorContrast } from "../image/localColorContrast";

const format = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ratioText = (ratio: number) => `${format.format(Math.floor(ratio * 100) / 100)}:1`;

export function ColorContrastResult({ foreground, background }: { foreground: string; background: string }) {
  const result = inspectColorContrast(foreground, background);
  if (!result) return <p role="status">İki düz renk seç; altı haneli renk kodu gerekir.</p>;
  return <div role="status" className="space-y-2">
    <p>Ölçülen oran: {ratioText(result.ratio)}.
      {" "}{result.passes ? "Normal metin için 4,50:1 eşiğini karşılıyor." : "Normal metin için 4,50:1 eşiğinin altında."}</p>
    <p aria-hidden="true" className="rounded px-3 py-2" style={{ color: foreground, backgroundColor: background }}>Örnek başlık</p>
    {result.suggestion && <>
      <p>Yerel öneri: {result.suggestion.color === "#000000" ? "siyah" : "beyaz"} yazı, {ratioText(result.suggestion.ratio)}.</p>
      <p aria-hidden="true" className="rounded px-3 py-2" style={{ color: result.suggestion.color, backgroundColor: background }}>Örnek başlık</p>
    </>}
  </div>;
}

export default function LocalColorContrast() {
  const [foreground, setForeground] = useState("#777777");
  const [background, setBackground] = useState("#ffffff");
  const [measured, setMeasured] = useState<{ foreground: string; background: string } | null>(null);
  return <details className="space-y-3 rounded border border-cyan-950 p-3">
    <summary className="cursor-pointer">Yazı ve zemin kontrastı</summary>
    <p>İki düz renk arasında normal yazının okunabilirliğini ölç. Görselden renk çekmez, tasarımı değiştirmez ve tek başına erişilebilirlik onayı değildir.</p>
    <div className="flex flex-wrap gap-3">
      <label>Yazı rengi <input type="color" value={foreground} onChange={event => {
        setForeground(event.target.value); setMeasured(null);
      }} /></label>
      <label>Zemin rengi <input type="color" value={background} onChange={event => {
        setBackground(event.target.value); setMeasured(null);
      }} /></label>
    </div>
    <button className="rounded border border-cyan-800 px-3 py-2 text-cyan-200" type="button"
      onClick={() => setMeasured({ foreground, background })}>Kontrastı ölç</button>
    {measured && <ColorContrastResult {...measured} />}
  </details>;
}
