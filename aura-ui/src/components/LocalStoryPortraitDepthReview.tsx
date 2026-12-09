import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DEPTH_COLORS, DEPTH_SELECTION_LIMIT, DEPTH_SIDE, inspectPortraitDepthBatch, inspectPortraitDepthFiles,
  inspectPortraitDepthReport, PORTRAIT_DEPTH_REPORT,
  type PortraitDepthBatch, type PortraitDepthReport, type PortraitDepthSample, type PortraitDepthView, type VerifiedPortraitDepth,
} from "../spatial/storyPortraitDepth";
import type { CalibrationProof, PortraitSheetEditionPair, PortraitSheetViewId } from "../spatial/storyPortraitReviewSheets";

const count = new Intl.NumberFormat("tr-TR");
const percent = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });
const mm = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signedMm = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const color = (value: number) => "#" + value.toString(16).padStart(6, "0");
const cap = (pixel: number) => Math.min(DEPTH_SIDE - 1, Math.max(0, Math.floor(pixel)));

export default function LocalStoryPortraitDepthReview({ pair, calibration, angle, onAngle }: {
  pair: PortraitSheetEditionPair; calibration: CalibrationProof; angle: PortraitSheetViewId;
  onAngle: (angle: PortraitSheetViewId) => void;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [expected, setExpected] = useState("");
  const [proof, setProof] = useState<PortraitDepthReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  function invalidate() {
    generation.current++;
    setProof(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => () => { generation.current++; }, []);

  async function check() {
    if (!file) return;
    invalidate();
    setBusy(true);
    const ticket = generation.current;
    try {
      const match = await inspectPortraitDepthReport(file, expected, pair, calibration);
      if (ticket === generation.current) setProof(match);
    } catch (reason) {
      if (ticket === generation.current) setError(reason instanceof Error ? reason.message : "Derinlik raporu denetlenemedi.");
    } finally { if (ticket === generation.current) setBusy(false); }
  }

  const view = proof?.views.find(value => value.id === angle);
  return <section className="story-portrait-calibration story-portrait-depth" aria-label="Ortak kadrajda yüz derinliği">
    {proof && <p role="status">Derinlik raporu ortak kadraj ve iki üretimle eşleşiyor.</p>}
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Yüz derinliği raporunu aç (isteğe bağlı)</summary>
      <p>Silüet aynı kalsa bile yanak veya burun kabartısı değişebilir. Bu katman, aynı pikselde kameraya ilk gelen iki yüz ağı noktasının derinliğini karşılaştırır.</p>
      <p>Işık, malzeme, saç örtüsü veya aynı anatomik noktanın hareketi ölçülmez. AURA modeli yeniden çizmez.</p>
      <label className="aura-stage-field">Yerel yüz derinliği raporu
        <input type="file" accept=".json,application/json" aria-label="Yerel yüz derinliği raporu"
          onChange={event => {
            invalidate();
            setFile(event.currentTarget.files?.[0] ?? null);
            event.currentTarget.value = "";
          }} />
      </label>
      <label className="aura-stage-field">Derinlik raporu için kayıtlı iz
        <input type="text" maxLength={70} value={expected} autoComplete="off" spellCheck={false}
          onChange={event => { invalidate(); setExpected(event.currentTarget.value); }} />
      </label>
      <p><code>{PORTRAIT_DEPTH_REPORT}</code> dosyasını ve yerel araçtan ayrı kaydettiğin izini kullan.</p>
      <button className="astral-pill" type="button" disabled={!file || !expected.trim() || busy}
        onClick={() => void check()}>Derinlik raporu izini denetle</button>
      {busy && <p role="status">Derinlik raporu ortak kadrajla karşılaştırılıyor…</p>}
      {error && <p role="alert">{error}</p>}
      {open && proof && view && <PortraitDepthBatchReview report={proof} view={view} onAngle={onAngle} />}
    </details>
  </section>;
}

const batchLabels = {
  verified: "İki dosya doğrulandı", invalid: "Raporla eşleşmedi",
  duplicate: "Aynı isim birden çok kez seçildi", incomplete: "PNG veya örnek tablosu eksik", empty: "Seçilmedi",
} as const;

function PortraitDepthBatchReview({ report, view, onAngle }: {
  report: PortraitDepthReport; view: PortraitDepthView; onAngle: (angle: PortraitSheetViewId) => void;
}) {
  const [results, setResults] = useState<PortraitDepthBatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const generation = useRef(0);
  const pending = useRef(false);
  const picker = useRef<HTMLInputElement>(null);

  function cancel() {
    generation.current++;
    pending.current = false;
    setBusy(false);
  }

  // Keep completed angle results after navigation, but a pending selection cannot cross an angle
  // switch. Layout cleanup fences obsolete inputs before a later paint or blob creation.
  useLayoutEffect(() => {
    if (pending.current) {
      cancel();
      setMessage("Açı değişti; bekleyen dosya denetimi durduruldu.");
    }
  }, [view.id]);
  useLayoutEffect(() => () => { generation.current++; }, []);

  function clear() {
    cancel();
    setResults(null);
    setMessage("");
    setError("");
  }

  async function check(files: readonly File[]) {
    clear();
    if (!files.length) return;
    const ticket = generation.current;
    const active = () => ticket === generation.current;
    pending.current = true;
    setBusy(true);
    try {
      const match = await inspectPortraitDepthBatch(files, report, active);
      if (active()) setResults(match);
    } catch (reason) {
      if (active()) setError(reason instanceof Error ? reason.message : "Derinlik dosyaları birlikte denetlenemedi.");
    } finally { if (active()) cancel(); }
  }

  const result = results?.angles.get(view.id);
  const verified = [...(results?.angles.values() ?? [])].filter(value => value.kind === "verified").length;
  return <>
    <section className="story-portrait-mask-batch story-portrait-depth-batch" aria-label="Derinlik dosyalarını birlikte denetle">
      <h6>Altı açı için derinlik dosyaları</h6>
      <p>Her açı için kaydedilen PNG ve .i16 örnek tablosunu birlikte seç. Onaylı rapordaki 12 sabit dosya dışında hiçbir dosya okunmaz. En fazla {DEPTH_SELECTION_LIMIT} dosya seçebilirsin.</p>
      <label className="aura-stage-field">Yerel derinlik dosyaları
        <input ref={picker} type="file" accept=".png,image/png,.i16,application/octet-stream" multiple aria-label="Yerel derinlik dosyaları"
          onChange={event => {
            void check(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }} />
      </label>
      {(busy || results || error || message) && <button className="astral-pill" type="button" onClick={() => { clear(); picker.current?.focus(); }}>
        Derinlik dosyası seçimini temizle
      </button>}
      {busy && <p role="status">Açıların PNG ve örnek tabloları sırayla denetleniyor…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {results && <>
        <p role="status">{verified}/6 açı doğrulandı. {results.ignored > 0 &&
          `Listede olmayan ${results.ignored} dosya okunmadan atlandı.`}</p>
        <details>
          <summary>Derinlik dosyalarının açıya göre durumu</summary>
          <p>Bir açı seçerek haritasına geçebilirsin. Yüzdeler yalnız o açıda iki yüzde de örnek bulunan pikseller üzerinden hesaplanır; farklı açılardaki pikseller aynı noktalar değildir.</p>
          <ul className="story-portrait-depth-angle-directory">
            {report.views.map(item => {
              const kind = results.angles.get(item.id)?.kind ?? "empty";
              const near = percent.format(item.counts.yaklasan / item.counts.ortak);
              const far = percent.format(item.counts.uzaklasan / item.counts.ortak);
              return <li key={item.id}>
                <button className="astral-pill" type="button" aria-current={item.id === view.id ? "true" : undefined}
                  onClick={() => onAngle(item.id)}>{item.image.label}</button>
                <strong>{batchLabels[kind]}</strong>
                {kind === "verified" && <span>Yaklaşan {near} · uzaklaşan {far}</span>}
              </li>;
            })}
          </ul>
        </details>
      </>}
    </section>
    <PortraitDepthAngle key={view.id} view={view} batchProof={result?.kind === "verified" ? result.proof : null} batchBusy={busy} />
  </>;
}

function PortraitDepthAngle({ view, batchProof, batchBusy }: {
  view: PortraitDepthView; batchProof: VerifiedPortraitDepth | null; batchBusy: boolean;
}) {
  const [png, setPng] = useState<File | null>(null);
  const [data, setData] = useState<File | null>(null);
  const [accepted, setAccepted] = useState<VerifiedPortraitDepth | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const stats = view.counts;
  const visible = batchProof ?? (batchBusy ? null : accepted);

  function invalidate() {
    generation.current++;
    setAccepted(null);
    setError("");
    setBusy(false);
  }
  useLayoutEffect(() => {
    if (batchBusy || batchProof) { invalidate(); setPng(null); setData(null); }
  }, [batchBusy, batchProof]);
  useLayoutEffect(() => () => { generation.current++; }, []);

  async function checkFiles() {
    if (!png || !data) return;
    invalidate();
    setBusy(true);
    const ticket = generation.current;
    try {
      const report = await inspectPortraitDepthFiles(png, data, view, () => ticket === generation.current);
      if (ticket === generation.current) setAccepted(report);
    } catch (reason) {
      if (ticket === generation.current) setError(reason instanceof Error ? reason.message : "Derinlik dosyaları denetlenemedi.");
    } finally { if (ticket === generation.current) setBusy(false); }
  }

  const rows = [
    ["Her iki yüz ağında da örnek", count.format(stats.ortak) + " piksel"],
    ["Eşik altında (0,3 mm)", count.format(stats.sabit) + " piksel"],
    ["Kameraya yaklaşan", count.format(stats.yaklasan) + " piksel"],
    ["Kameradan uzaklaşan", count.format(stats.uzaklasan) + " piksel"],
    ["Yalnız önceki yüzde", count.format(stats.yalniz_once) + " piksel"],
    ["Yalnız sonraki yüzde", count.format(stats.yalniz_sonra) + " piksel"],
    ["Ortak örneklerin ortancası", signedMm.format(stats.ortanca_q / 10) + " mm"],
    ["En büyük yaklaşma", mm.format(stats.en_yakin_q / 10) + " mm"],
    ["En büyük uzaklaşma", mm.format(stats.en_uzak_q / 10) + " mm"],
  ];
  return <section className="story-portrait-silhouette-measurement story-portrait-depth-angle" aria-label="Seçili açının yüz derinliği">
    <h6>{view.image.label}</h6>
    <p>{visible ? "Kayıtlı PNG renkleri ve örnek tablosu raporla eşleşiyor." :
      "Bu sayılar onaylı rapordan. PNG ve örnek tablosu henüz birlikte denetlenmedi."}</p>
    <dl className="story-portrait-silhouette-counts">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {!batchBusy && !batchProof && <>
    <label className="aura-stage-field">Derinlik farkı PNG dosyası
      <input type="file" accept=".png,image/png" aria-label="Derinlik farkı PNG dosyası"
        onChange={event => {
          invalidate();
          setPng(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = "";
        }} />
    </label>
    <p>Beklenen: <code>{view.image.fileName}</code></p>
    <label className="aura-stage-field">İşaretli derinlik örnek tablosu
      <input type="file" accept=".i16,application/octet-stream" aria-label="İşaretli derinlik örnek tablosu"
        onChange={event => {
          invalidate();
          setData(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = "";
        }} />
    </label>
    <p>Beklenen: <code>{view.data.fileName}</code></p>
    <button className="astral-pill" type="button" disabled={!png || !data || busy}
      onClick={() => void checkFiles()}>Derinlik görüntüsünü ve örnekleri denetle</button>
    {busy && <p role="status">PNG renkleri ve 102.400 örnek denetleniyor…</p>}
    {error && <p role="alert">{error}</p>}
    </>}
    {visible && <PortraitDepthMap accepted={visible} label={view.image.label} />}
  </section>;
}

function sampleText(sample: PortraitDepthSample) {
  switch (sample.kind) {
    case "none": return "İki yüzde de örnek yok.";
    case "before": return "Yalnız önceki yüzde örnek var.";
    case "after": return "Yalnız sonraki yüzde örnek var.";
    default: {
      if (!("signedTenthsMm" in sample)) return "";
      const value = mm.format(Math.abs(sample.signedTenthsMm) / 10) + " mm";
      if (sample.kind === "near") return `${value} kameraya yakın.`;
      if (sample.kind === "far") return `${value} kameradan uzak.`;
      return sample.signedTenthsMm === 0 ? "Değişim ölçülmedi." : `${value} fark, 0,3 mm eşiğinin altında.`;
    }
  }
}

function PortraitDepthMap({ accepted, label }: { accepted: VerifiedPortraitDepth; label: string }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [point, setPoint] = useState({ x: 160, y: 160 });
  const result = accepted.sample(point.x, point.y);
  useEffect(() => {
    const next = URL.createObjectURL(accepted.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [accepted]);
  const legend = [
    ["Kameraya yaklaşan", DEPTH_COLORS.near[1]], ["Kameradan uzaklaşan", DEPTH_COLORS.far[1]],
    ["0,3 mm eşiğinin altında", DEPTH_COLORS.stable], ["Yalnız önceki yüz", DEPTH_COLORS.before],
    ["Yalnız sonraki yüz", DEPTH_COLORS.after], ["Örnek yok", DEPTH_COLORS.none],
  ] as const;
  return <figure className="story-portrait-depth-map">
    {failed ? <p role="alert">Doğrulanan derinlik görüntüsü tarayıcıda tekrar açılamadı.</p> : url &&
      <button className="story-portrait-depth-sample" type="button" aria-label="Derinlik haritasında piksel seç"
        onClick={event => {
          if (!event.detail) return;
          const box = event.currentTarget.getBoundingClientRect();
          setPoint({ x: cap(DEPTH_SIDE * (event.clientX - box.left) / box.width),
            y: cap(DEPTH_SIDE * (event.clientY - box.top) / box.height) });
        }}
        onKeyDown={event => {
          const step = event.shiftKey ? 8 : 1;
          const directions: Record<string, readonly [number, number]> = {
            ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
          };
          if (event.key === "Home") { event.preventDefault(); setPoint({ x: 160, y: 160 }); return; }
          const direction = directions[event.key];
          if (!Array.isArray(direction)) return;
          event.preventDefault();
          setPoint(({ x, y }) => ({ x: cap(x + direction[0]), y: cap(y + direction[1]) }));
        }}>
        <img src={url} alt={label} width={DEPTH_SIDE} height={DEPTH_SIDE} onError={() => setFailed(true)} />
        <span className="story-portrait-depth-point" aria-hidden="true"
          style={{ left: (point.x + .5) / DEPTH_SIDE * 100 + "%", top: (point.y + .5) / DEPTH_SIDE * 100 + "%" }} />
      </button>}
    <figcaption>Bir piksele dokun veya ok tuşlarını kullan. Shift ile sekiz piksel ilerle, Home ile ortaya dön.</figcaption>
    <output aria-live="polite">{point.x}, {point.y} · {sampleText(result)}</output>
    <ul className="story-portrait-depth-legend">
      {legend.map(([text, swatch]) => <li key={text}><span aria-hidden="true" style={{ backgroundColor: color(swatch) }} />{text}</li>)}
    </ul>
  </figure>;
}
