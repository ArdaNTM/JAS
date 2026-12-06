import { useState } from "react";
import EnvelopeMockupEditor from "./EnvelopeMockupEditor";
import OrthographicStillRegion from "./OrthographicStillRegion";
import { estimateSourcedOrthographicEnvelope, observeFrontOrthographicStill, type FrontOnlyObservation, type SourcedEnvelopeOutcome, type StillDimensions, type StillSources } from "../spatial/orthographicStill";
import {
  DEMO_REFERENCE_MM, DEMO_VIEWS, ENVELOPE_AXES, ORTHOGRAPHIC_VIEWS,
  parseMeasurement, projectEnvelope,
  type OrthographicViewId, type ViewMeasurements,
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

type SourceDimensions = Partial<Record<OrthographicViewId, StillDimensions>>;
export function OrthographicEnvelopeResult({ outcome, sample, sources = {} }: {
  outcome: SourcedEnvelopeOutcome; sample: boolean; sources?: SourceDimensions;
}) {
  if (outcome.kind === "duplicate-source") return <p role="status">{viewLabel[outcome.first]} ve {viewLabel[outcome.repeated]} görünüşte
    aynı PNG kullanılıyor. Adı farklı olsa da dosya içeriği aynı. Ayrı görünüşler seç; çevre kutusu oluşturulmadı.</p>;
  if (outcome.kind === "reference") return <p role="status">Bilinen referans uzunluğunu 1 ile 1.000 mm arasında gir.</p>;
  if (outcome.kind === "view") return <p role="status">{viewLabel[outcome.view]} görünüşte tüm piksel değerlerini kontrol et. Referans 10–20.000 piksel, ölçü çizgileri 1–20.000 piksel olmalı.</p>;
  if (outcome.kind === "range") return <p role="status">{axisLabel[outcome.axis]} ölçüsü 1–10.000 mm sınırının dışında. Piksel ve referans değerlerini kontrol et.</p>;
  if (outcome.kind === "disagreement") return <p role="status">{axisLabel[outcome.axis]} ölçüleri uyuşmuyor: {format(outcome.estimate.first)} ve {format(outcome.estimate.second)} mm.
    {" "}Fark {format(outcome.estimate.delta)} mm, denetim sınırı {format(outcome.estimate.tolerance)} mm. Çevre kutusu oluşturulmadı.</p>;
  return <section aria-label="Çevre kutusu sonucu">
    <strong>Hesaplanan yaklaşık çevre kutusu</strong>
    <p>{sample ? "Kaynak: temsili karton kutu ölçüleri." : "Kaynak: kullanıcının belirlediği üç görünüşün ölçüleri."}</p>
    {!sample && <ul>{ORTHOGRAPHIC_VIEWS.map(({ id }) => <li key={id}>{viewLabel[id]}: {sources[id]
      ? `yerel PNG’de işaretlenen bölge (${sources[id]?.width} × ${sources[id]?.height} piksel kaynak)` : "elle girilen sayılar"}</li>)}</ul>}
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

export function FrontOnlyObservationResult({ observation }: { observation: FrontOnlyObservation }) {
  if (observation.kind !== "front-observation") return <p role="status">{
    observation.kind === "source" ? "Ön görünüşe bir yerel PNG’den ölçü bölgesi aktar."
      : observation.kind === "reference" ? "Bilinen referans uzunluğunu 1 ile 1.000 mm arasında gir."
        : observation.kind === "front" ? "Ön ölçülerin tümü PNG sınırlarında olmalı; referans çizgisi en az 10 piksel olmalı."
          : "Hesaplanan ön genişlik ve yükseklik 1–10.000 mm sınırında olmalı."
  }</p>;
  const { known, approximate } = observation;
  return <section aria-label="Tek PNG’den ön görünüş gözlemi">
    <strong>Tek PNG’den ön görünüş gözlemi</strong>
    <dl>
      <dt>Bilinen: kullanıcı tarafından verilen</dt>
      <dd>Ön görünüş PNG’si: {known.sourcePixels.width} × {known.sourcePixels.height} piksel. İşaretlenen bölge
        {" "}{format(known.spans.horizontalPx)} × {format(known.spans.verticalPx)} piksel; ölçek varsayımı
        {" "}{format(known.spans.scalePx)} piksellik yatay çizgi için {format(known.referenceMm)} mm.</dd>
      <dt>Yaklaşık: yalnızca ön düzlem</dt>
      <dd>Genişlik {format(approximate.widthMm)} mm, yükseklik {format(approximate.heightMm)} mm
        {" "}({format(approximate.mmPerPixel)} mm/piksel). Perspektif veya kalibrasyon doğrulanmadı.</dd>
      <dt>Bilinmeyen: arka yüz ve derinlik</dt>
      <dd>Arka yüz ölçüsü ve derinlik bu görüntüden belirlenemez. Kapalı model, kutu veya dışa aktarım oluşturulmadı.</dd>
    </dl>
    <p>Yaklaşık kutu için yan ve üst görünüş ölçülerini ayrı gir. Bu gözlem üretim ölçüsü değildir.</p>
  </section>;
}

export default function LocalOrthographicEnvelope() {
  const [reference, setReference] = useState("");
  const [views, setViews] = useState(() => stringViews());
  const [sample, setSample] = useState(false);
  const [sources, setSources] = useState<StillSources>({});
  const [stillView, setStillView] = useState<OrthographicViewId>("front");
  const [pickerVersion, setPickerVersion] = useState(0);
  const [mockupOpen, setMockupOpen] = useState<"closed" | "measured" | "local">("closed");
  const [outcome, setOutcome] = useState<SourcedEnvelopeOutcome | null>(null);
  const [frontObservation, setFrontObservation] = useState<FrontOnlyObservation | null>(null);
  const invalidate = () => { setMockupOpen("closed"); setOutcome(null); setFrontObservation(null); setSample(false); };
  return <details className="astral-card" onToggle={event => {
    if (!event.currentTarget.open) {
      setPickerVersion(version => version + 1);
      setMockupOpen("closed");
      if (ORTHOGRAPHIC_VIEWS.some(({ id }) => sources[id])) {
        setViews(current => {
          const cleared = { ...current };
          for (const { id } of ORTHOGRAPHIC_VIEWS) if (sources[id]) cleared[id] = stringViews()[id];
          return cleared;
        });
        setSources({});
        invalidate();
      }
    }
  }}>
    <summary>Üç görünüşten yaklaşık kutu</summary>
    <p>Ön, yan ve üst görünüşler perspektifsiz, aynı nesneye ait ve eksenlerle hizalı olmalı.
      Aynı bilinen uzunluğun görünüş düzlemindeki karşılığını her görünüşte ölç. Sayıları yaz ya da kendi yerel PNG’inde elle bölge işaretle.</p>
    <p>Bir ekseni gösteren iki görünüş için, fark 1 mm veya ortalamanın %2’sinden büyük olan sınırı aşarsa sonuç verilmez. Bu sınır ölçüm doğruluğu garantisi değildir.</p>
    <details onToggle={event => {
      if (!event.currentTarget.open) setPickerVersion(version => version + 1);
    }}>
      <summary>Yerel PNG üzerinde bölge işaretle</summary>
      <p>Dosya bu cihazda kalır. Aynı içeriğe sahip PNG’ler ayrı görünüş sayılmaz; farklı dosyalar da kamera açısını kanıtlamaz.
        AURA fotoğraftan şekil veya ölçek çıkarmaz. Yaklaşık kutu paneli kapanınca PNG’den alınan satırlar silinir.</p>
      <label>PNG’nin ait olduğu görünüş
        <select value={stillView} onChange={event => {
          const selection = ORTHOGRAPHIC_VIEWS.find(view => view.id === event.currentTarget.value);
          if (selection) setStillView(selection.id);
        }}>
          {ORTHOGRAPHIC_VIEWS.map(({ id }) => <option key={id} value={id}>{viewLabel[id]}</option>)}
        </select>
      </label>
      <OrthographicStillRegion key={`${stillView}:${pickerVersion}`} onMeasure={(measurement, dimensions) => {
        setViews(current => ({ ...current, [stillView]: {
          scalePx: String(measurement.scalePx), horizontalPx: String(measurement.horizontalPx), verticalPx: String(measurement.verticalPx),
        } }));
        setSources(current => ({ ...current, [stillView]: dimensions }));
        invalidate();
      }} />
    </details>
    <form onSubmit={event => {
      event.preventDefault();
      setMockupOpen("closed");
      setFrontObservation(null);
      setOutcome(estimateSourcedOrthographicEnvelope(parseMeasurement(reference), {
        front: parseView(views.front), side: parseView(views.side), top: parseView(views.top),
      }, sources));
    }}>
      <label>Bilinen referans uzunluğu (mm)
        <input type="text" inputMode="decimal" maxLength={9} value={reference} onChange={event => {
          setReference(event.currentTarget.value); invalidate();
        }} />
      </label>
      {ORTHOGRAPHIC_VIEWS.map(({ id, axes }) => <fieldset key={id}>
        <legend>{viewLabel[id]} görünüş</legend>
        {sources[id] && <>
          <p>Ölçü kaynağı: yerel PNG’de elle işaretlenen bölge. Sayılar düzenlense de kaynak değişmez.</p>
          <button type="button" className="astral-pill" onClick={() => {
            setViews(current => ({ ...current, [id]: stringViews()[id] }));
            setSources(current => ({ ...current, [id]: undefined }));
            if (stillView === id) setPickerVersion(version => version + 1);
            invalidate();
          }}>{viewLabel[id]} PNG ölçüsünü kaldır</button>
        </>}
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
        {sources.front && <button type="button" className="astral-pill" onClick={() => {
          invalidate();
          setFrontObservation(observeFrontOrthographicStill(parseMeasurement(reference), parseView(views.front), sources.front));
        }}>Arka yüz ölçüsü bu PNG’den bilinebilir mi?</button>}
        <button type="button" className="astral-pill" onClick={() => {
          setReference(String(DEMO_REFERENCE_MM)); setViews(stringViews(DEMO_VIEWS)); setSources({});
          setPickerVersion(version => version + 1); setSample(true); setOutcome(null); setFrontObservation(null); setMockupOpen("closed");
        }}>Karton kutu örneğini doldur</button>
        <button type="button" className="astral-pill" onClick={() => {
          setReference(""); setViews(stringViews()); setSources({}); setPickerVersion(version => version + 1); invalidate();
        }}>Ölçüleri temizle</button>
      </div>
    </form>
    {frontObservation && <FrontOnlyObservationResult observation={frontObservation} />}
    {outcome && <OrthographicEnvelopeResult outcome={outcome} sample={sample} sources={sources} />}
    {outcome?.kind === "envelope" && <button type="button" className="astral-pill"
      aria-expanded={mockupOpen === "measured"} onClick={() => setMockupOpen(open => open === "measured" ? "closed" : "measured")}>
      {mockupOpen === "measured" ? "Temsili kutu taslağını kapat" : "Düzenlenebilir temsili kutu aç"}
    </button>}
    {!frontObservation && <button type="button" className="astral-pill" aria-expanded={mockupOpen === "local"}
      onClick={() => setMockupOpen(open => open === "local" ? "closed" : "local")}>
      {mockupOpen === "local" ? "Yerel taslak düzenleyicisini kapat" : "Kaydedilmiş kutu taslağını aç"}
    </button>}
    {outcome?.kind === "envelope" && mockupOpen === "measured" &&
      <EnvelopeMockupEditor key="measured" measured={outcome.dimensions} />}
    {!frontObservation && mockupOpen === "local" && <EnvelopeMockupEditor key="local" />}
  </details>;
}
