import { useEffect, useRef, useState } from "react";
import {
  DEPTH_COLORS, DEPTH_SIDE, inspectPortraitDepthFiles, inspectPortraitDepthReport, PORTRAIT_DEPTH_REPORT,
  type PortraitDepthReport, type PortraitDepthSample, type PortraitDepthView, type VerifiedPortraitDepth,
} from "../spatial/storyPortraitDepth";
import type { CalibrationProof, PortraitSheetEditionPair, PortraitSheetViewId } from "../spatial/storyPortraitReviewSheets";

const count = new Intl.NumberFormat("tr-TR");
const mm = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signedMm = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const color = (value: number) => "#" + value.toString(16).padStart(6, "0");
const cap = (pixel: number) => Math.min(DEPTH_SIDE - 1, Math.max(0, Math.floor(pixel)));

export default function LocalStoryPortraitDepthReview({ pair, calibration, angle }: {
  pair: PortraitSheetEditionPair; calibration: CalibrationProof; angle: PortraitSheetViewId;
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
      {open && view && <PortraitDepthAngle key={view.id} view={view} />}
    </details>
  </section>;
}

function PortraitDepthAngle({ view }: { view: PortraitDepthView }) {
  const [png, setPng] = useState<File | null>(null);
  const [data, setData] = useState<File | null>(null);
  const [accepted, setAccepted] = useState<VerifiedPortraitDepth | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const stats = view.counts;

  function invalidate() {
    generation.current++;
    setAccepted(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => () => { generation.current++; }, []);

  async function checkFiles() {
    if (!png || !data) return;
    invalidate();
    setBusy(true);
    const ticket = generation.current;
    try {
      const report = await inspectPortraitDepthFiles(png, data, view);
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
    <p>{accepted ? "Kayıtlı PNG renkleri ve örnek tablosu raporla eşleşiyor." :
      "Bu sayılar onaylı rapordan. PNG ve örnek tablosu henüz birlikte denetlenmedi."}</p>
    <dl className="story-portrait-silhouette-counts">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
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
    {accepted && <PortraitDepthMap accepted={accepted} label={view.image.label} />}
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
