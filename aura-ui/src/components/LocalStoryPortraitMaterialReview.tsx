import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  inspectPortraitMaterialReport, inspectPortraitMaterialSwatches, MATERIAL_CENTER_COUNT, MATERIAL_PRECISION, MATERIAL_SIDE,
  PORTRAIT_MATERIAL_REPORT, type MaterialRegion, type PortraitMaterialReport, type VerifiedMaterialSwatches,
} from "../spatial/storyPortraitMaterial";
import type { CalibrationProof, PortraitSheetEditionPair } from "../spatial/storyPortraitReviewSheets";
import "./localStoryPortraitMaterialReview.css";

const count = new Intl.NumberFormat("tr-TR");
const coefficient = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 6 });
const average = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
const names = { renk_q: "Taban renk", puruz_q: "Pürüzlülük", metalik_q: "Metaliklik" } as const;

export default function LocalStoryPortraitMaterialReview({ pair, calibration }: {
  pair: PortraitSheetEditionPair; calibration: CalibrationProof;
}) {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [expected, setExpected] = useState("");
  const [proof, setProof] = useState<PortraitMaterialReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);

  function cancel() {
    generation.current++;
    pending.current = false;
    setBusy(false);
  }
  function invalidate() {
    cancel();
    setProof(null);
    setError("");
  }
  useLayoutEffect(() => () => { generation.current++; }, []);

  async function check() {
    if (!file || pending.current || !expected.trim()) return;
    invalidate();
    pending.current = true;
    setBusy(true);
    const ticket = generation.current;
    try {
      const match = await inspectPortraitMaterialReport(file, expected, pair, calibration);
      if (ticket === generation.current) setProof(match);
    } catch (reason) {
      if (ticket === generation.current) setError(reason instanceof Error ? reason.message : "Malzeme raporu denetlenemedi.");
    } finally {
      if (ticket === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  return <section className="story-portrait-calibration story-portrait-material" aria-label="Ortak kadrajda portre malzemesi">
    {proof && <p role="status">Malzeme raporu ortak kadraj ve iki üretimle eşleşiyor.</p>}
    <details ref={disclosure} open={open} onToggle={event => {
      if (event.target !== event.currentTarget) return;
      const next = event.currentTarget.open;
      if (!next) cancel();
      setOpen(next);
    }}>
      <summary onClick={() => {
        if (!disclosure.current?.open) return;
        // The native toggle event may coalesce a rapid same-turn close/reopen.
        // Retire the swatch scope even when the visible panel remains open.
        cancel();
        setRevision(previous => previous + 1);
      }}>Portre malzemesi raporunu aç (isteğe bağlı)</summary>
      <p>Malzeme ve yüz biçimini ayrı incele. Blender bu numuneleri iki üretim için aynı küre, kamera ve ışıkla oluşturdu. AURA karakteri ya da malzemeyi burada yeniden çizmez.</p>
      <p>Rapor taban rengi, pürüzlülük ve metalikliği kapsar. Bağlı dokular, saydamlık ve yüzün ne kadarının saçla örtüldüğü bu ölçüme dahil değildir.</p>
      <label className="aura-stage-field">Yerel portre malzemesi raporu
        <input type="file" accept=".json,application/json" aria-label="Yerel portre malzemesi raporu"
          onChange={event => {
            invalidate();
            setFile(event.currentTarget.files?.[0] ?? null);
            event.currentTarget.value = "";
          }} />
      </label>
      <label className="aura-stage-field">Malzeme raporu için kayıtlı iz
        <input type="text" maxLength={70} value={expected} autoComplete="off" spellCheck={false}
          onChange={event => { invalidate(); setExpected(event.currentTarget.value); }} />
      </label>
      <p><code>{PORTRAIT_MATERIAL_REPORT}</code> dosyasını ve yerel araçtan ayrı kaydettiğin izini kullan.</p>
      <button className="astral-pill" type="button" disabled={!file || !expected.trim()} aria-disabled={busy || undefined}
        onClick={() => void check()}>Malzeme raporu izini denetle</button>
      {busy && <p role="status">Malzeme raporu ortak kadrajla karşılaştırılıyor…</p>}
      {error && <p role="alert">{error}</p>}
      {open && proof && <MaterialRegionReview key={revision} proof={proof} />}
    </details>
  </section>;
}

function MaterialRegionReview({ proof }: { proof: PortraitMaterialReport }) {
  const changed = proof.regions.filter(row => row.changed.length);
  const [changedOnly, setChangedOnly] = useState(changed.length > 0);
  const [selectedId, setSelectedId] = useState((changed[0] ?? proof.regions[0]).id);
  const visible = changedOnly ? changed : proof.regions;
  const selected = visible.find(item => item.id === selectedId) ?? visible[0];

  return <>
    <p>{changed.length ? `${changed.length}/8 bölgede raporlanan malzeme katsayısı değişti.` :
      "İncelenen sekiz bölgenin malzeme katsayıları aynı. Bu, yüz biçiminin değişmediği anlamına gelmez."}</p>
    <label className="story-material-filter">
      <input type="checkbox" checked={changedOnly} disabled={!changed.length}
        onChange={event => setChangedOnly(event.currentTarget.checked)} /> Yalnız katsayısı değişen bölgeler
    </label>
    <label className="aura-stage-field">Portre malzemesi bölgesi
      <select aria-label="Portre malzemesi bölgesi" value={selected.id} onChange={event => {
        const picked = visible.find(item => item.id === event.currentTarget.value);
        if (picked) setSelectedId(picked.id);
      }}>
        {visible.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <MaterialSamples key={selected.id} region={selected} />
  </>;
}

function formatRGB(rgb: readonly number[]) { return rgb.map(value => coefficient.format(value / MATERIAL_PRECISION)).join(" / "); }

function MaterialSamples({ region }: { region: MaterialRegion }) {
  const [beforeFile, setBeforeFile] = useState<File | null>(null);
  const [afterFile, setAfterFile] = useState<File | null>(null);
  const [verified, setVerified] = useState<VerifiedMaterialSwatches | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [markCenter, setMarkCenter] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const figuresId = useId();
  const metrics = region.samples;

  function invalidate() {
    generation.current++;
    pending.current = false;
    setVerified(null);
    setError("");
    setBusy(false);
    setMarkCenter(false);
  }
  useLayoutEffect(() => () => { generation.current++; }, []);

  async function check() {
    if (!beforeFile || !afterFile || pending.current) return;
    invalidate();
    pending.current = true;
    setBusy(true);
    const ticket = generation.current;
    try {
      const result = await inspectPortraitMaterialSwatches(beforeFile, afterFile, region, () => ticket === generation.current);
      if (ticket === generation.current) setVerified(result);
    } catch (reason) {
      if (ticket === generation.current) setError(reason instanceof Error ? reason.message : "Malzeme numuneleri denetlenemedi.");
    } finally {
      if (ticket === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  const rows = [
    { id: "renk_q", before: formatRGB(region.before.color), after: formatRGB(region.after.color) },
    { id: "puruz_q", before: coefficient.format(region.before.roughness / MATERIAL_PRECISION),
      after: coefficient.format(region.after.roughness / MATERIAL_PRECISION) },
    { id: "metalik_q", before: coefficient.format(region.before.metallic / MATERIAL_PRECISION),
      after: coefficient.format(region.after.metallic / MATERIAL_PRECISION) },
  ] as const;
  return <section className="story-material-samples" aria-label="Seçili portre malzemesi">
    <h6>{region.label}</h6>
    <p>{region.changed.length ? "Değişen katsayı: " + region.changed.map(key => names[key]).join(", ") :
      "Bu bölgede raporlanan malzeme katsayıları aynı."}</p>
    <table className="story-material-table">
      <caption>Onaylı rapordaki katsayılar (0–1, taban renk doğrusal RGB)</caption>
      <thead><tr><th scope="col">Katsayı</th><th scope="col">Önce</th><th scope="col">Sonra</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><th scope="row">{names[row.id]}</th>
        <td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
    </table>
    <label className="aura-stage-field">Önceki malzeme PNG numunesi
      <input type="file" ref={picker} accept=".png,image/png" aria-label="Önceki malzeme PNG numunesi"
        onChange={event => {
          invalidate(); setBeforeFile(event.currentTarget.files?.[0] ?? null); event.currentTarget.value = "";
        }} />
    </label>
    <p>Beklenen: <code>{region.before.image.fileName}</code></p>
    <label className="aura-stage-field">Sonraki malzeme PNG numunesi
      <input type="file" accept=".png,image/png" aria-label="Sonraki malzeme PNG numunesi"
        onChange={event => {
          invalidate(); setAfterFile(event.currentTarget.files?.[0] ?? null); event.currentTarget.value = "";
        }} />
    </label>
    <p>Beklenen: <code>{region.after.image.fileName}</code></p>
    <div className="story-material-controls">
      <button className="astral-pill" type="button" disabled={!beforeFile || !afterFile} aria-disabled={busy || undefined}
        onClick={() => void check()}>İki malzeme numunesini denetle</button>
      {(beforeFile || afterFile || error) && <button className="astral-pill" type="button"
        onClick={() => { invalidate(); setBeforeFile(null); setAfterFile(null); picker.current?.focus(); }}>
        Malzeme numunelerini temizle
      </button>}
    </div>
    {busy && <p role="status">İki PNG ve merkez ölçümleri denetleniyor…</p>}
    {error && <p role="alert">{error}</p>}
    {verified && <>
      <p role="status">İki PNG’nin izi ve merkez ölçümleri raporla eşleşiyor.</p>
      <label className="story-material-filter">
        <input type="checkbox" aria-controls={figuresId} checked={markCenter}
          onChange={event => setMarkCenter(event.currentTarget.checked)} /> Ölçülen 64 × 64 pikseli işaretle
      </label>
      <MaterialFigures id={figuresId} verified={verified} region={region} markCenter={markCenter} />
      <dl className="story-portrait-silhouette-counts">
        <div><dt>Kanal farkı en az 3 olan merkez pikselleri</dt><dd>{count.format(metrics.above)} / {count.format(MATERIAL_CENTER_COUNT)}</dd></div>
        <div><dt>En büyük kanal farkı</dt><dd>{count.format(metrics.peak)} / 255</dd></div>
        <div><dt>Piksel başına ortalama en büyük kanal farkı</dt><dd>{average.format(metrics.meanMilli / 1000)}</dd></div>
      </dl>
      <p>Farklar 8 bit RGB kodlarında ölçülür. Bu, algısal renk farkı veya fiziksel ışık ölçümü değildir.</p>
    </>}
  </section>;
}

function MaterialFigures({ id, verified, region, markCenter }: {
  id: string; verified: VerifiedMaterialSwatches; region: MaterialRegion; markCenter: boolean;
}) {
  const [urls, setUrls] = useState<readonly [string, string] | null>(null);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    if (failed) return;
    const before = URL.createObjectURL(verified.before);
    const after = URL.createObjectURL(verified.after);
    setUrls([before, after]);
    return () => { URL.revokeObjectURL(before); URL.revokeObjectURL(after); };
  }, [verified, failed]);
  if (failed) return <p role="alert">Doğrulanan malzeme PNG’lerinden biri tekrar açılamadı.</p>;
  if (!urls) return null;
  return <div id={id} className="story-material-figures" aria-label="Doğrulanmış iki malzeme numunesi">
    {(["Önce", "Sonra"] as const).map((label, index) => <figure key={label}>
      <div className="story-material-image">
        <img src={urls[index]} width={MATERIAL_SIDE} height={MATERIAL_SIDE} alt={`${region.label} · ${label} malzeme`}
          onError={() => setFailed(true)} />
        {markCenter && <span className="story-material-image-center" aria-hidden="true" />}
      </div>
      <figcaption>{label} · Merkez ortalama RGB: {(index ? region.samples.after : region.samples.before).join(" / ")}</figcaption>
    </figure>)}
  </div>;
}
