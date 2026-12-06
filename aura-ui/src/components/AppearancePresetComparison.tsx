import { useEffect, useRef, useState } from "react";
import { drawAppearanceComparison, type AppearanceComparison } from "../image/photoAppearanceComparison";

const checker = { background: "repeating-conic-gradient(#30414e 0% 25%, #1d2b37 0% 50%) 0 0 / 16px 16px" };
const surface = "block h-auto w-full rounded border border-cyan-950";

export function AppearanceComparisonCanvases({ input }: { input: AppearanceComparison }) {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<{ input: AppearanceComparison; ok: boolean } | null>(null);
  useEffect(() => {
    const scheduled = requestAnimationFrame(() => {
      let ok = false;
      try {
        if (before.current && after.current) ok = drawAppearanceComparison(before.current, after.current, input);
      } catch {
        // Keep the numeric review and explicit application available.
      }
      setResult({ input, ok });
    });
    return () => cancelAnimationFrame(scheduled);
  }, [input]);

  const finished = result?.input === input;
  return <>
    {!finished && <p role="status">Görsel karşılaştırma hazırlanıyor…</p>}
    {finished && !result?.ok && <p role="status">Görsel karşılaştırma bu cihazda açılamadı. Ayar değerlerini yine inceleyebilirsin.</p>}
    <div hidden={!finished || !result?.ok}>
      <div className="grid gap-3 sm:grid-cols-2">
        <figure>
          <figcaption className="text-sm">Uygulanan görünüm</figcaption>
          <canvas ref={before} className={surface} style={checker}
            role="img" aria-label="Şu anda uygulanan görünümün önizlemesi" />
        </figure>
        <figure>
          <figcaption className="text-sm">Dosyadan gelen görünüm · henüz uygulanmadı</figcaption>
          <canvas ref={after} className={surface} style={checker}
            role="img" aria-label="Henüz uygulanmamış görünümün önizlemesi" />
        </figure>
      </div>
    </div>
  </>;
}

export default function AppearancePresetComparison({ input }: { input: AppearanceComparison }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer">Uygulanan görünümle görsel olarak karşılaştır</summary>
    {open && <>
      <p className="text-sm">İki görünümde de aynı kırpma, dönüş, yansıtma ve tuval kullanılır. Kareli zemin saydamlığı gösterir; PNG’ye eklenmez.</p>
      <AppearanceComparisonCanvases input={input} />
    </>}
  </details>;
}
