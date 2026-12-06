import { useEffect, useRef, useState } from "react";
import {
  applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, primitiveColor, reviewPrimitivePlan, undoPrimitivePlan,
  type PlanReview, type PrimitivePlan,
} from "../spatial/localPrimitivePlan";

export const SAMPLE_PRIMITIVE_PLAN = "Mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nSarı silindir 20 × 25 mm; merkez 0 × 32,5 × 0 mm";
const fmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

export function PrimitivePlanPreview({ parts }: { parts: PrimitivePlan }) {
  return <>
    <ol>{parts.map((part, i) => <li key={i}>
      {part.color} {part.kind} · {part.dimensions.map(value => fmt.format(value)).join(" × ")} mm
      {" · Merkez: "}{part.center.map(value => fmt.format(value)).join(" × ")} mm
    </li>)}</ol>
    {([["Ön", 0], ["Yan", 2]] as const).map(([label, axis]) => {
      const extents = parts.map(part => ({ x: part.center[axis] - part.dimensions[axis] / 2,
        y: -part.center[1] - part.dimensions[1] / 2, width: part.dimensions[axis], height: part.dimensions[1],
        color: primitiveColor(part) }));
      const minX = Math.min(...extents.map(item => item.x)) - 3;
      const maxX = Math.max(...extents.map(item => item.x + item.width)) + 3;
      const minY = Math.min(...extents.map(item => item.y)) - 3;
      const maxY = Math.max(...extents.map(item => item.y + item.height)) + 3;
      return <svg key={label} role="img" aria-label={label + " görünüş (ölçekli şema)"} className="inline-block h-28 w-5/12"
        viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}>
        {extents.map(({ color, ...rect }, i) => <rect key={i} {...rect} fill={color} fillOpacity={0.78}
          stroke="currentColor" strokeWidth="0.35" />)}
      </svg>;
    })}
  </>;
}

export default function LocalPrimitivePlan({ voiceInput = null, onVoiceInputUsed, blocked = false }: {
  voiceInput?: string | null; onVoiceInputUsed?: (input: string) => void; blocked?: boolean;
}) {
  const [text, setText] = useState("");
  const [history, setHistory] = useState(emptyPlanHistory);
  const [review, setReview] = useState<{ plan: PlanReview; source: "text" | "voice" } | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    if (!voiceInput || !onVoiceInputUsed) return;
    const plan = blocked ? null : reviewPrimitivePlan(history, voiceInput);
    setReview(plan ? { plan, source: "voice" } : null);
    setNotice(plan ? "" : "Ses planı önizlemeye alınamadı.");
    onVoiceInputUsed(voiceInput);
  }, [voiceInput, onVoiceInputUsed, history, blocked]);

  function changeText(value: string) { setText(value); setReview(null); setNotice(""); }
  function commit(next: typeof history) {
    generation.current++;
    setBusy(false);
    setHistory(next); setReview(null); setNotice("");
  }
  async function download() {
    if (!history.current || busy) return;
    const job = ++generation.current;
    const parts = history.current;
    setBusy(true); setNotice("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (job !== generation.current) return;
      const bytes = await exportCreativeGlb(makePrimitivePlan(parts));
      if (job !== generation.current) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const link = document.createElement("a");
        link.href = url; link.download = "aura-geometrik-kompozisyon.glb"; link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch { if (job === generation.current) setNotice("Model dosyası indirilemedi."); }
    finally { if (job === generation.current) setBusy(false); }
  }
  return <section aria-label="Yerel geometrik kompozisyon" className="space-y-2 rounded border border-cyan-900 p-3">
    <h3 className="font-medium">Metinle geometrik kompozisyon</h3>
    <p>Her satıra bir renkli kutu veya silindir yaz (2–4 parça). Kutu ölçüleri genişlik × yükseklik × derinlik;
      silindir ölçüleri çap × yükseklik. Merkez koordinatları X × Y × Z sırasındadır. Yalnızca mm.
      Temsili modeldir; üretim veya fiziksel uyum göstermez.</p>
    <details><summary>Sesle parça planı örneği</summary>
      <p>Ses metnini kontrol ettikten sonra 3B parça planını önizle. Örneğin: Parça planı:
        Mavi kutu kırk çarpı yirmi çarpı otuz milimetre, merkez sıfır çarpı on çarpı sıfır milimetre.
        Sonraki parça: sarı silindir yirmi çarpı yirmi beş milimetre, merkez sıfır çarpı otuz iki virgül beş çarpı sıfır milimetre.</p>
    </details>
    <button type="button" className="astral-pill" onClick={() => changeText(SAMPLE_PRIMITIVE_PLAN)}>Örnek taslağı doldur</button>
    <label className="block">Türkçe parça planı
      <textarea className="block w-full rounded border border-cyan-900 p-2" rows={4} value={text} maxLength={420}
        onChange={event => changeText(event.currentTarget.value)} />
    </label>
    <button type="button" className="astral-pill" disabled={!text.trim()} onClick={() => {
      const next = reviewPrimitivePlan(history, text);
      setReview(next ? { plan: next, source: "text" } : null);
      setNotice(next ? "" : "Planı okuyamadım. Örnek biçimini, parça sayısını, ölçüleri (2–200 mm) ve merkezleri (±250 mm) kontrol et. Parçaların dış sınırları iç içe geçemez.");
    }}>Planı önizle</button>
    {notice && <p role="status">{notice}</p>}
    {review && <section aria-label="Uygulanmamış parça önizlemesi">
      <p>{review.source === "voice" ? "İncelenen ses metninden önizleme: henüz uygulanmadı." : "Önizleme: henüz uygulanmadı."}</p>
      <PrimitivePlanPreview parts={review.plan.next} />
      <button type="button" className="astral-pill" disabled={blocked || review.plan.base !== history}
        onClick={() => { if (!blocked && review.plan.base === history) commit(applyPrimitivePlan(history, review.plan)); }}>Parça planını uygula</button>
      <button type="button" className="astral-pill" onClick={() => setReview(null)}>Önizlemeyi kapat</button>
    </section>}
    {history.current && <section aria-label="Uygulanan model">
      <PrimitivePlanPreview parts={history.current} />
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void download()}>
        {busy ? "Model hazırlanıyor…" : "Uygulanan modeli GLB olarak indir"}
      </button>
    </section>}
    {!!history.past.length && <button type="button" className="astral-pill" onClick={() => commit(undoPrimitivePlan(history))}>
      Son uygulamayı geri al
    </button>}
  </section>;
}
