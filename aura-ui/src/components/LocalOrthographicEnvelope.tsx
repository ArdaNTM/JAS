import { useState } from "react";
import {
  DEMO_REFERENCE_MM, DEMO_VIEWS, ENVELOPE_AXES, ORTHOGRAPHIC_VIEWS, estimateOrthographicEnvelope,
  parseMeasurement, projectEnvelope,
  type EnvelopeOutcome, type OrthographicViewId, type ViewMeasurements,
} from "../spatial/orthographicEnvelope";

const viewLabel = { front: "Ön", side: "Yan", top: "Üst" };
const axisLabel = { width: "Genişlik", height: "Yükseklik", depth: "Derinlik" };
const format = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 6 });
const fields = ["scalePx", "horizontalPx", "verticalPx"] as const;
type StringViews = Record<OrthographicViewId, Record<typeof fields[number], string>>;
const stringViews = (source?: ViewMeasurements): StringViews => ({
  front: { scalePx: String(source?.front.scalePx ?? ""), horizontalPx: String(source?.front.horizontalPx ?? ""), verticalPx: String(source?.front.verticalPx ?? "") },
  side: { scalePx: String(source?.side.scalePx ?? ""), horizontalPx: String(source?.side.horizontalPx ?? ""), verticalPx: String(source?.side.verticalPx ?? "") },
  top: { scalePx: String(source?.top.scalePx ?? ""), horizontalPx: String(source?.top.horizontalPx ?? ""), verticalPx: String(source?.top.verticalPx ?? "") },
});
const parseView = (source: StringViews[OrthographicViewId]) => ({
  scalePx: parseMeasurement(source.scalePx), horizontalPx: parseMeasurement(source.horizontalPx), verticalPx: parseMeasurement(source.verticalPx),
});

export function OrthographicEnvelopeResult({ outcome, sample }: { outcome: EnvelopeOutcome; sample: boolean }) {
  if (outcome.kind === "reference") return <p role="status">Bilinen referans uzunluğunu 1 ile 1.000 mm arasında gir.</p>;
  if (outcome.kind === "view") return <p role="status">{viewLabel[outcome.view]} görünüşte tüm piksel değerlerini kontrol et. Referans 10–20.000 piksel, ölçü çizgileri 1–20.000 piksel olmalı.</p>;
  if (outcome.kind === "range") return <p role="status">{axisLabel[outcome.axis]} ölçüsü 1–10.000 mm sınırının dışında. Piksel ve referans değerlerini kontrol et.</p>;
  if (outcome.kind === "disagreement") return <p role="status">{axisLabel[outcome.axis]} ölçüleri uyuşmuyor: {format(outcome.estimate.first)} ve {format(outcome.estimate.second)} mm.
    {" "}Fark {format(outcome.estimate.delta)} mm, denetim sınırı {format(outcome.estimate.tolerance)} mm. Çevre kutusu oluşturulmadı.</p>;
  return <section aria-label="Çevre kutusu sonucu">
    <strong>Hesaplanan yaklaşık çevre kutusu</strong>
    <p>{sample ? "Kaynak: temsili karton kutu ölçüleri." : "Kaynak: elle girilen üç görünüşün ölçüleri."}</p>
    <svg viewBox="0 0 320 188" width="320" height="188" className="max-w-full" role="img" aria-label="Ölçülerin oranını gösteren temsili üç boyutlu kutu">
      {projectEnvelope(outcome.dimensions).map((points, index) =>
        <polygon key={index} points={points} fill={["#145781", "#10364f", "#1a7992"][index]} stroke="#92e3ef" />)}
    </svg>
    <dl>{ENVELOPE_AXES.map(axis => <div key={axis}><dt>{axisLabel[axis]}</dt><dd>{format(outcome.dimensions[axis])} mm
      {" · İki görünüş arasındaki fark: "}{format(outcome.estimates[axis].delta)} mm</dd></div>)}</dl>
    <p>Her eksende iki ölçüden büyük olan kullanıldı. Ölçek: {ORTHOGRAPHIC_VIEWS.map(({ id }) =>
      `${viewLabel[id]} ${format(outcome.mmPerPixel[id])} mm/piksel`).join(" · ")}.</p>
    <p>Görünmeyen yüzeyler, iç yapı, gerçek şekil ve ölçüm hatası bilinmiyor. Çizim üretim ölçüsü değildir.</p>
  </section>;
}

export default function LocalOrthographicEnvelope() {
  const [reference, setReference] = useState("");
  const [views, setViews] = useState(() => stringViews());
  const [sample, setSample] = useState(false);
  const [outcome, setOutcome] = useState<EnvelopeOutcome | null>(null);
  const invalidate = () => { setOutcome(null); setSample(false); };
  return <details className="astral-card">
    <summary>Üç görünüşten yaklaşık kutu</summary>
    <p>Ön, yan ve üst görünüşler perspektifsiz, aynı nesneye ait ve eksenlerle hizalı olmalı.
      Aynı bilinen uzunluğun görünüş düzlemindeki karşılığını her görünüşte ölç. Fotoğraf veya dosya okunmaz.</p>
    <p>Bir ekseni gösteren iki görünüş için, fark 1 mm veya ortalamanın %2’sinden büyük olan sınırı aşarsa sonuç verilmez. Bu sınır ölçüm doğruluğu garantisi değildir.</p>
    <form onSubmit={event => {
      event.preventDefault();
      setOutcome(estimateOrthographicEnvelope(parseMeasurement(reference), {
        front: parseView(views.front), side: parseView(views.side), top: parseView(views.top),
      }));
    }}>
      <label>Bilinen referans uzunluğu (mm)
        <input type="text" inputMode="decimal" maxLength={9} value={reference} onChange={event => {
          setReference(event.currentTarget.value); invalidate();
        }} />
      </label>
      {ORTHOGRAPHIC_VIEWS.map(({ id, axes }) => <fieldset key={id}>
        <legend>{viewLabel[id]} görünüş</legend>
        {fields.map((field, index) => <label key={field}>{index === 0 ? "Referans çizgisi" : axisLabel[axes[index - 1]]} (piksel)
          <input type="text" inputMode="decimal" maxLength={9} value={views[id][field]} onChange={event => {
            const value = event.currentTarget.value;
            setViews(current => ({ ...current, [id]: { ...current[id], [field]: value } }));
            invalidate();
          }} />
        </label>)}
      </fieldset>)}
      <div className="astral-chips">
        <button type="submit" className="astral-pill">Kutuyu hesapla</button>
        <button type="button" className="astral-pill" onClick={() => {
          setReference(String(DEMO_REFERENCE_MM)); setViews(stringViews(DEMO_VIEWS)); setSample(true); setOutcome(null);
        }}>Karton kutu örneğini doldur</button>
        <button type="button" className="astral-pill" onClick={() => {
          setReference(""); setViews(stringViews()); invalidate();
        }}>Ölçüleri temizle</button>
      </div>
    </form>
    {outcome && <OrthographicEnvelopeResult outcome={outcome} sample={sample} />}
  </details>;
}
