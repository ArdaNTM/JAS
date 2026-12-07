import { useState } from "react";
import EnvelopeMockupEditor from "./EnvelopeMockupEditor";
import OrthographicStillRegion from "./OrthographicStillRegion";
import { estimateOrthographicInputs, type StillSources } from "../spatial/orthographicStill";
import {
  DEMO_REFERENCE_MM, DEMO_VIEWS, ENVELOPE_AXES, ORTHOGRAPHIC_VIEWS,
  parseMeasurement, projectEnvelope,
  type OrthographicViewId, type ReferenceChecks, type ViewMeasurements,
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

type CheckDraft = Partial<Record<OrthographicViewId, { length: string; span: string }>>;
export function readReferenceChecks(draft: CheckDraft): ReferenceChecks {
  const checks: ReferenceChecks = {};
  for (const { id } of ORTHOGRAPHIC_VIEWS) {
    const check = draft[id];
    if (check) checks[id] = { lengthMm: parseMeasurement(check.length), spanPx: parseMeasurement(check.span) };
  }
  return checks;
}

type Outcome = ReturnType<typeof estimateOrthographicInputs>;
export function OrthographicEnvelopeResult({ outcome, sample, sources = {} }: {
  outcome: Outcome; sample: boolean; sources?: StillSources;
}) {
  if (outcome.kind === "duplicate-still") return <p role="status">{viewLabel[outcome.first]} ve {viewLabel[outcome.repeated]} görünüşte
    aynı PNG kullanılmış. İki farklı açı için farklı görseller seç. Çevre kutusu oluşturulmadı.</p>;
  if (outcome.kind === "duplicate-still-pixels") return <p role="status">{viewLabel[outcome.first]} ve {viewLabel[outcome.repeated]} görünüşte
    farklı PNG dosyaları aynı görüntüyü içeriyor. İki farklı açı için farklı görseller seç. Çevre kutusu oluşturulmadı.</p>;
  if (outcome.kind === "still-comparison-unavailable") return <p role="status">Bu ortam PNG kaynaklarını karşılaştıramadı.
    Farklı açılardan elde ettiğin ölçüleri elle girebilirsin. Çevre kutusu oluşturulmadı.</p>;
  if (outcome.kind === "reference") return <p role="status">Bilinen referans uzunluğunu 1 ile 1.000 mm arasında gir.</p>;
  if (outcome.kind === "view") return <p role="status">{viewLabel[outcome.view]} görünüşte tüm piksel değerlerini kontrol et. Referans 10–20.000 piksel, ölçü çizgileri 1–20.000 piksel olmalı.</p>;
  if (outcome.kind === "check-input") return <p role="status">{viewLabel[outcome.view]} görünüşte ikinci çizginin uzunluğunu ve piksel karşılığını gir.
    Uzunluk 1–1.000 mm, çizgi 10–20.000 piksel olmalı. Çevre kutusu oluşturulmadı.</p>;
  if (outcome.kind === "check-disagreement") return <p role="status">{viewLabel[outcome.view]} görünüşte iki referansın ölçeği uyuşmuyor:
    {" "}{format(outcome.primaryScale)} ve {format(outcome.checkScale)} mm/piksel. Fark %{format(outcome.differencePercent)}, sınır %2. Çevre kutusu oluşturulmadı.</p>;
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
    {outcome.checkedViews?.length && <p>İkinci referansla tutarlılığı denetlendi: {outcome.checkedViews.map(id => viewLabel[id]).join(", ")}.
      {" "}Ölçek, ilk referanstan alındı; kesin ölçüm doğrulanmadı.</p>}
    <p>Görünmeyen yüzeyler, iç yapı, gerçek şekil ve ölçüm hatası bilinmiyor. Çizim üretim ölçüsü değildir.</p>
    {!sample && Object.values(sources).some(Boolean) && <p>Birebir aynı dosyalar ve aynı boyutta aynı piksel değerlerini içeren görüntüler denetlenir. Kırpma, yeniden boyutlandırma ve kamera açıları doğrulanmaz.</p>}
  </section>;
}

export default function LocalOrthographicEnvelope() {
  const [reference, setReference] = useState("");
  const [checkDraft, setCheckDraft] = useState<CheckDraft>({});
  const [views, setViews] = useState(() => stringViews());
  const [sample, setSample] = useState(false);
  const [sources, setSources] = useState<StillSources>({});
  const [stillView, setStillView] = useState<OrthographicViewId>("front");
  const [pickerVersion, setPickerVersion] = useState(0);
  const [mockupOpen, setMockupOpen] = useState<"closed" | "measured" | "local">("closed");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const invalidate = () => { setMockupOpen("closed"); setOutcome(null); setSample(false); };
  return <details className="astral-card" onToggle={event => {
    if (!event.currentTarget.open) {
      setPickerVersion(version => version + 1);
      setMockupOpen("closed");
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
      <p>Dosya bu cihazda kalır. AURA fotoğraftan şekil, ölçek veya kamera açısı çıkarmaz.</p>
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
        setCheckDraft(current => ({ ...current, [stillView]: current[stillView] ? { length: "", span: "" } : undefined }));
        invalidate();
      }} />
    </details>
    <form onSubmit={event => {
      event.preventDefault();
      setMockupOpen("closed");
      setOutcome(estimateOrthographicInputs(parseMeasurement(reference), {
        front: parseView(views.front), side: parseView(views.side), top: parseView(views.top),
      }, readReferenceChecks(checkDraft), sources));
    }}>
      <label>Bilinen referans uzunluğu (mm)
        <input type="text" inputMode="decimal" maxLength={9} value={reference} onChange={event => {
          setReference(event.currentTarget.value); invalidate();
        }} />
      </label>
      {ORTHOGRAPHIC_VIEWS.map(({ id, axes }) => <fieldset key={id}>
        <legend>{viewLabel[id]} görünüş</legend>
        {sources[id] && <p>Ölçü kaynağı: yerel PNG’de elle işaretlenen bölge.</p>}
        {fields.map((field, index) => <label key={field}>{index === 0 ? "Referans çizgisi" : axisLabel[axes[index - 1]]} (piksel)
          <input type="text" inputMode="decimal" maxLength={9} value={views[id][field]} onChange={event => {
            const value = event.currentTarget.value;
            setViews(current => ({ ...current, [id]: { ...current[id], [field]: value } }));
            setSources(current => ({ ...current, [id]: undefined }));
            invalidate();
          }} />
        </label>)}
        <label><input type="checkbox" checked={Boolean(checkDraft[id])} onChange={event => {
          const selected = event.currentTarget.checked;
          setCheckDraft(current => ({ ...current, [id]: selected ? { length: "", span: "" } : undefined }));
          invalidate();
        }} /> Aynı görünüşte ikinci bir referans çizgisiyle ölçeği denetle</label>
        {checkDraft[id] && <div>
          <p>İlk çizgiden farklı ve aynı ölçüm düzlemindeki, uzunluğu bilinen bir çizgiyi kullan. Fark %2’yi aşarsa sonuç üretilemez.</p>
          {(["length", "span"] as const).map(field => <label key={field}>{field === "length" ? "İkinci çizginin uzunluğu (mm)" : "İkinci çizginin karşılığı (piksel)"}
            <input type="text" inputMode="decimal" maxLength={9} value={checkDraft[id]?.[field] ?? ""} onChange={event => {
              const value = event.currentTarget.value;
              setCheckDraft(current => current[id] ? { ...current, [id]: { ...current[id], [field]: value } } : current);
              invalidate();
            }} />
          </label>)}
        </div>}
      </fieldset>)}
      <div className="astral-chips">
        <button type="submit" className="astral-pill">Kutuyu hesapla</button>
        <button type="button" className="astral-pill" onClick={() => {
          setCheckDraft({}); setReference(String(DEMO_REFERENCE_MM)); setViews(stringViews(DEMO_VIEWS)); setSources({});
          setPickerVersion(version => version + 1); setSample(true); setOutcome(null); setMockupOpen("closed");
        }}>Karton kutu örneğini doldur</button>
        <button type="button" className="astral-pill" onClick={() => {
          setCheckDraft({}); setReference(""); setViews(stringViews()); setSources({}); setPickerVersion(version => version + 1); invalidate();
        }}>Ölçüleri temizle</button>
      </div>
    </form>
    {outcome && <OrthographicEnvelopeResult outcome={outcome} sample={sample} sources={sources} />}
    {outcome?.kind === "envelope" && <button type="button" className="astral-pill"
      aria-expanded={mockupOpen === "measured"} onClick={() => setMockupOpen(open => open === "measured" ? "closed" : "measured")}>
      {mockupOpen === "measured" ? "Temsili kutu taslağını kapat" : "Düzenlenebilir temsili kutu aç"}
    </button>}
    <button type="button" className="astral-pill" aria-expanded={mockupOpen === "local"}
      onClick={() => setMockupOpen(open => open === "local" ? "closed" : "local")}>
      {mockupOpen === "local" ? "Yerel taslak düzenleyicisini kapat" : "Kaydedilmiş kutu taslağını aç"}
    </button>
    {outcome?.kind === "envelope" && mockupOpen === "measured" &&
      <EnvelopeMockupEditor key="measured" measured={outcome.dimensions} />}
    {mockupOpen === "local" && <EnvelopeMockupEditor key="local" />}
  </details>;
}
