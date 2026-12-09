import { useEffect, useId, useRef, useState } from "react";
import LocalStoryPortraitDepthReview from "./LocalStoryPortraitDepthReview";
import LocalStoryPortraitMaterialReview from "./LocalStoryPortraitMaterialReview";
import LocalStoryPortraitMouthReview from "./LocalStoryPortraitMouthReview";
import {
  comparePortraitSheetEditions, inspectPortraitSharedCalibration, inspectPortraitSheet, inspectPortraitSheetPng, SHEET_MANIFEST, SHEET_PAIR_MANIFEST,
  type CalibrationProof, type PortraitSheetEditionPair,
  type PortraitSheetView, type PortraitSheetViewId, type ReadOnlyPortraitSheet,
} from "../spatial/storyPortraitReviewSheets";
import {
  centerPortraitDetail, DETAIL_STOPS, FULL_PORTRAIT_DETAIL, pointPortraitDetail, projectPortraitDetail,
  stepPortraitDetail, zoomPortraitDetail, type DetailDirection,
} from "../spatial/storyPortraitDetail";
import {
  inspectPortraitMaskBatch, inspectPortraitSilhouettePng, inspectPortraitSilhouetteReport,
  PORTRAIT_MASK_SELECTION_LIMIT, PORTRAIT_SILHOUETTE_MANIFEST, SILHOUETTE_LEGEND,
  type PortraitMaskBatch, type PortraitSilhouettePart, type PortraitSilhouetteRegion, type PortraitSilhouetteReport,
} from "../spatial/storyPortraitSilhouette";
import "./localStoryPortraitSheetReview.css";

type StoryScope = Readonly<{ source: ArrayBuffer; actor: string }>;
type Side = "first" | "second";
type ReviewMode = "angles" | "editions";
const names = { first: "Birinci kare", second: "İkinci kare" } as const;

export default function LocalStoryPortraitSheetReview({ source, actor }: StoryScope) {
  const [open, setOpen] = useState(false);
  return <section className="story-portrait-sheet" aria-label="Kaydedilmiş portre kareleri">
    <h5>Üretilmiş portreyi karşılaştır</h5>
    <p>Seçili karakterin daha önce yerelde çıkarılan iki Blender karesini yan yana incele. Buradan model veya görüntü üretilmez.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={() => setOpen(previous => !previous)}>
      {open ? "Kare incelemesini kapat" : "Kaydedilmiş kareleri incele"}
    </button>
    {open && <PortraitSheetSession source={source} actor={actor} />}
  </section>;
}

function PortraitSheetSession(scope: StoryScope) {
  const [mode, setMode] = useState<ReviewMode>("angles");
  const [proof, setProof] = useState<ReadOnlyPortraitSheet | null>(null);
  function change(mode: ReviewMode) {
    setProof(null);
    setMode(mode);
  }
  return <div className="story-portrait-sheet-fields">
    <fieldset className="story-portrait-sheet-mode">
      <legend>Karşılaştırma türü</legend>
      <label><input type="radio" name="portrait-sheet-mode" checked={mode === "angles"}
        onChange={() => change("angles")} /> Bir teslimde iki açı</label>
      <label><input type="radio" name="portrait-sheet-mode" checked={mode === "editions"}
        onChange={() => change("editions")} /> İki teslimde önce ve sonra</label>
    </fieldset>
    {mode === "angles" ? <>
      <ReceiptPicker {...scope} onProof={setProof} />
      {proof && <PortraitSheetCompare key={proof.manifestSha256} proof={proof} />}
    </> : <PortraitSheetEditions {...scope} />}
  </div>;
}

function ReceiptPicker({ source, actor, name, onProof }: StoryScope & {
  name?: "Önce" | "Sonra";
  onProof: (proof: ReadOnlyPortraitSheet | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [expected, setExpected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const generation = useRef(0);

  function invalidate() {
    generation.current++;
    onProof(null);
    setAccepted(false);
    setError("");
    setBusy(false);
  }

  useEffect(() => {
    invalidate();
    setFile(null);
    setExpected("");
    return () => { generation.current++; };
  }, [source, actor]);

  async function review() {
    if (!file) return;
    invalidate();
    const ticket = generation.current;
    setBusy(true);
    try {
      const match = await inspectPortraitSheet(file, expected, source, actor);
      if (ticket === generation.current) {
        setAccepted(true);
        onProof(match);
      }
    } catch (reason) {
      if (ticket === generation.current) setError(reason instanceof Error ? reason.message : "Portre teslimi doğrulanamadı.");
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }

  const fileLabel = name ? name + " portre teslim makbuzu" : "Yerel portre teslim makbuzu";
  const digestLabel = name ? name + " tesliminin kayıtlı izi" : "Yerel üretimden not aldığın teslim izi";
  return <div className="story-portrait-sheet-fields">
    <p>{name ? `${name} portresinin ${SHEET_MANIFEST} dosyasını ve yalnız o üretim için sakladığın izi kullan.` :
      <>Blender inceleme çıktısından <code>{SHEET_MANIFEST}</code> dosyasını seç. Yerel aracın verdiği SHA-256 izini kendin gir. HTML dosyası burada açılmaz.</>}</p>
    <label className="aura-stage-field">{fileLabel}
      <input type="file" accept=".json,application/json" onChange={event => {
        invalidate();
        setFile(event.currentTarget.files?.[0] ?? null);
        event.currentTarget.value = "";
      }} aria-label={fileLabel} />
    </label>
    {file && <p className="story-portrait-sheet-file">{file.name}</p>}
    <label className="aura-stage-field">{digestLabel}
      <input type="text" maxLength={70} value={expected} autoComplete="off" spellCheck={false}
        onChange={event => { invalidate(); setExpected(event.currentTarget.value); }} />
    </label>
    <button className="astral-pill" type="button" disabled={!file || !expected.trim() || busy}
      onClick={() => void review()}>{name ? name + " teslim izini denetle" : "Portre teslim izini denetle"}</button>
    {busy && <p role="status">Yerel öykü ve teslim izleri karşılaştırılıyor…</p>}
    {error && <p role="alert">{error}</p>}
    {name && accepted && <p role="status">{name} teslimi seçili öykü ve karakterle eşleşiyor.</p>}
  </div>;
}

function PortraitSheetEditions(scope: StoryScope) {
  const [before, setBefore] = useState<ReadOnlyPortraitSheet | null>(null);
  const [after, setAfter] = useState<ReadOnlyPortraitSheet | null>(null);
  let paired: PortraitSheetEditionPair | null = null;
  let error = "";
  if (before && after) {
    try { paired = comparePortraitSheetEditions(before, after); }
    catch (reason) { error = reason instanceof Error ? reason.message : "Portre teslimleri karşılaştırılamadı."; }
  }
  return <section aria-label="Önce ve sonra portre teslimleri">
    <p>Her teslimin kaydettiğin izini ayrı doğrula. İki üretim aynı öyküye ve aynı karaktere ait olmalı; birini diğerinin yerine onaylamazsın. HTML açılmaz.</p>
    <div className="story-portrait-sheet-compare">
      <fieldset className="story-portrait-sheet-side"><legend>Önce teslimi</legend>
        <ReceiptPicker {...scope} name="Önce" onProof={setBefore} />
      </fieldset>
      <fieldset className="story-portrait-sheet-side"><legend>Sonra teslimi</legend>
        <ReceiptPicker {...scope} name="Sonra" onProof={setAfter} />
      </fieldset>
    </div>
    {error && <p role="alert">{error}</p>}
    {paired && <PortraitSheetEditionAngle key={paired.before.manifestSha256 + paired.after.manifestSha256} pair={paired} />}
  </section>;
}

function PortraitSheetEditionAngle({ pair }: { pair: PortraitSheetEditionPair }) {
  const [angle, setAngle] = useState<PortraitSheetViewId>("on");
  const [calibration,setCalibration] = useState<CalibrationProof|null>(null);
  const frame = pair.angles.find(item => item.id === angle)!;
  return <section className="story-portrait-sheet-edition-proof" aria-label="Aynı açıda önce ve sonra">
    <p role="status">İki farklı üretim aynı öykü ve karakter için doğrulandı.</p>
    <PortraitCalibrationPicker pair={pair} onProof={setCalibration} />
    <label>Ortak karşılaştırma açısı
      <select aria-label="Ortak karşılaştırma açısı" value={angle} onChange={event => {
        const picked = pair.angles.find(item => item.id === event.currentTarget.value);
        if (picked) setAngle(picked.id);
      }}>
        {pair.angles.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    {calibration && <PortraitSilhouettePicker key={"silhouette:"+calibration.manifestSha256} pair={pair}
      calibration={calibration} angle={angle}/>}
    {calibration && <LocalStoryPortraitDepthReview key={"depth:"+calibration.manifestSha256} pair={pair}
      calibration={calibration} angle={angle} onAngle={setAngle} />}
    {calibration && <LocalStoryPortraitMaterialReview key={"material:"+calibration.manifestSha256} pair={pair}
      calibration={calibration} />}
    {calibration && <LocalStoryPortraitMouthReview key={"mouth:"+calibration.manifestSha256} pair={pair}
      calibration={calibration} />}
    <p>İki tarafta seçili açı aynıdır. Dosya adları eşit olsa da her PNG yalnız kendi tesliminin iziyle denetlenir. Açı değişirse iki eski kare kaldırılır.</p>
    <PortraitEditionFrame key={frame.id} frame={frame} before={pair.before} after={pair.after} />
    <p>Karşılaştırma dosya eşleşmesini gösterir; portre kalitesini veya motorun çalıştığını onaylamaz.</p>
  </section>;
}

function PortraitCalibrationPicker({ pair, onProof }: {
  pair: PortraitSheetEditionPair; onProof: (proof: CalibrationProof|null) => void;
}) {
  const [file,setFile] = useState<File|null>(null);
  const [expected,setExpected] = useState("");
  const [checked,setChecked] = useState(false);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const generation=useRef(0);

  function invalidate() {
    generation.current++;
    onProof(null);
    setChecked(false);
    setError("");
    setBusy(false);
  }
  useEffect(() => () => { generation.current++; }, []);

  async function review() {
    if (!file) return;
    invalidate();
    const ticket=generation.current;
    setBusy(true);
    try {
      const proof=await inspectPortraitSharedCalibration(file,expected,pair);
      if (ticket===generation.current) {
        setChecked(true);
        onProof(proof);
      }
    } catch (reason) {
      if (ticket===generation.current) setError(reason instanceof Error ? reason.message : "Ortak kadraj makbuzu okunamadı.");
    } finally { if (ticket===generation.current) setBusy(false); }
  }

  return <section className="story-portrait-calibration" aria-label="Ortak kadraj makbuzu">
    {checked ? <p role="status">Ortak kadraj makbuzu eşleşiyor.</p> :
      <p>Aynı isimli açılar farklı kırpılmış olabilir. Makbuz yoksa ortak kadraj doğrulanmış sayılmaz.</p>}
    <details>
      <summary>Ortak kadraj makbuzunu ekle (isteğe bağlı)</summary>
      <p>İki teslimi birlikte üreten yerel aracın verdiği <code>{SHEET_PAIR_MANIFEST}</code> dosyasını seç, ayrıca kaydettiğin izi gir. AURA makbuzun eşleşmesini denetler; kamerayı yeniden hesaplamaz.</p>
      <label className="aura-stage-field">Yerel ortak kadraj makbuzu
        <input type="file" accept=".json,application/json" aria-label="Yerel ortak kadraj makbuzu"
          onChange={event => {
            invalidate();
            setFile(event.currentTarget.files?.[0] ?? null);
            event.currentTarget.value="";
          }} />
      </label>
      {file && <p className="story-portrait-sheet-file">{file.name}</p>}
      <label className="aura-stage-field">Ortak kadraj için kayıtlı iz
        <input type="text" maxLength={70} value={expected} autoComplete="off" spellCheck={false}
          onChange={event => { invalidate(); setExpected(event.currentTarget.value); }} />
      </label>
      <button className="astral-pill" type="button" disabled={!file || !expected.trim() || busy}
        onClick={() => void review()}>Ortak kadraj izini denetle</button>
      {busy && <p role="status">Ortak kadraj izleri karşılaştırılıyor…</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  </section>;
}

function PortraitSilhouettePicker({ pair, calibration, angle }: {
  pair: PortraitSheetEditionPair; calibration: CalibrationProof; angle: PortraitSheetViewId;
}) {
  const [opened,setOpened]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [expected,setExpected]=useState("");
  const [proof,setProof]=useState<PortraitSilhouetteReport|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [part,setPart]=useState<PortraitSilhouettePart>("bas");
  const generation=useRef(0);

  function invalidate() {
    generation.current++;
    setProof(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => () => { generation.current++; }, []);

  async function review() {
    if (!file) return;
    invalidate();
    const ticket=generation.current;
    setBusy(true);
    try {
      const match=await inspectPortraitSilhouetteReport(file,expected,pair,calibration);
      if (ticket===generation.current) setProof(match);
    } catch (reason) {
      if (ticket===generation.current) setError(reason instanceof Error ? reason.message : "Silüet raporu okunamadı.");
    } finally { if (ticket===generation.current) setBusy(false); }
  }

  const view=proof?.views.find(entry=>entry.id===angle);
  const region=view?.[part];
  const countText=(count: number)=>cropNumber.format(count);

  return <section className="story-portrait-calibration story-portrait-silhouette" aria-label="Ortak kadrajda silüet farkı">
    {proof && <p role="status">Silüet raporu ortak kadraj ve iki üretimle eşleşiyor.</p>}
    <details open={opened} onToggle={event=>setOpened(event.currentTarget.open)}>
      <summary>Silüet farkı raporunu aç (isteğe bağlı)</summary>
      <p>Önce ve sonra baş veya yüz ağının kapladığı alanı karşılaştır. Bu yerel PNG maskesi malzemeyi, ışığı veya gizlenen yüzeyleri ölçmez.</p>
      <p>Yerel aracın verdiği <code>{PORTRAIT_SILHOUETTE_MANIFEST}</code> dosyasını seç. Kaydettiğin silüet raporu izini ayrı gir.</p>
      <label className="aura-stage-field">Yerel silüet raporu
        <input type="file" accept=".json,application/json" aria-label="Yerel silüet raporu"
          onChange={event=>{
            invalidate();
            setFile(event.currentTarget.files?.[0]??null);
            event.currentTarget.value="";
          }}/>
      </label>
      {file&&<p className="story-portrait-sheet-file">{file.name}</p>}
      <label className="aura-stage-field">Silüet raporu için kayıtlı iz
        <input type="text" maxLength={70} value={expected} autoComplete="off" spellCheck={false}
          onChange={event=>{invalidate();setExpected(event.currentTarget.value);}} />
      </label>
      <button className="astral-pill" type="button" disabled={!file||!expected.trim()||busy}
        onClick={()=>void review()}>Silüet raporu izini denetle</button>
      {busy&&<p role="status">Silüet raporu dosya izleri karşılaştırılıyor…</p>}
      {error&&<p role="alert">{error}</p>}
      {opened && proof && region && <PortraitMaskBatchReview proof={proof} region={region}>
      <>
        <h6>{region.artifact.label}</h6>
        <label>Silüet ölçüm bölgesi
          <select aria-label="Silüet ölçüm bölgesi" value={part} onChange={event=>{
            const value=event.currentTarget.value;
            if(value==="bas"||value==="yuz")setPart(value);
          }}>
            <option value="bas">Baş: yüz ve çevresindeki ağlar</option>
            <option value="yuz">Yüz ağı: saçla örtülse de ayrı ölçüm</option>
          </select>
        </label>
        <dl className="story-portrait-silhouette-counts">
          {SILHOUETTE_LEGEND.map(([id,label,color])=><div key={id}>
            <dt><span aria-hidden="true" style={{backgroundColor:color}} />{label}</dt>
            <dd>{countText(region[id])} piksel</dd>
          </div>)}
        </dl>
        <details>
          <summary>Piksel sınır kutuları</summary>
          <p>320 × 320 karenin sol üstünden ölçülür. Sıra: sol, üst, sağ, alt.</p>
          <dl><dt>Önce</dt><dd><code>{region.before.join(", ")}</code></dd>
            <dt>Sonra</dt><dd><code>{region.after.join(", ")}</code></dd></dl>
        </details>
        <p>Maske eklenirse dosya izi, renk sınıfları, piksel sayısı ve sınırlar denetlenir. AURA karakter ağını yeniden çizmez.</p>
      </>
      </PortraitMaskBatchReview>}
    </details>
  </section>;
}

function PortraitMaskBatchReview({ proof, region, children }: {
  proof: PortraitSilhouetteReport; region: PortraitSilhouetteRegion; children: React.ReactNode;
}) {
  const [results, setResults] = useState<PortraitMaskBatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);

  function clear() {
    generation.current++;
    setResults(null);
    setBusy(false);
    setError("");
  }
  useEffect(() => () => { generation.current++; }, []);

  async function check(files: readonly File[]) {
    clear();
    if (!files.length) return;
    const ticket = generation.current;
    const active = () => ticket === generation.current;
    setBusy(true);
    try {
      const match = await inspectPortraitMaskBatch(files, proof, active);
      if (active()) setResults(match);
    } catch (reason) {
      if (active()) setError(reason instanceof Error ? reason.message : "Silüet maskeleri okunamadı.");
    } finally { if (active()) setBusy(false); }
  }

  const selectedName = region.artifact.fileName;
  const selected = results?.masks.get(selectedName);
  const verified = [...(results?.masks.values() ?? [])].filter(value => value.kind === "verified").length;
  return <>
    <section className="story-portrait-mask-batch" aria-label="Silüet maskelerini birlikte denetle">
      <h6>Açıları tek seçimle denetle</h6>
      <p>En fazla {PORTRAIT_MASK_SELECTION_LIMIT} dosya seçebilirsin. Yalnız bu rapordaki 12 sabit PNG adı okunur. Aynı isimden birden çok dosya varsa hiçbiri kullanılmaz. Dosyalar bu panelden çıkmaz.</p>
      <label className="aura-stage-field">Yerel silüet maskeleri
        <input type="file" multiple accept=".png,image/png" aria-label="Yerel silüet maskeleri"
          onChange={event => {
            void check(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }} />
      </label>
      {(busy || results || error) && <button className="astral-pill" type="button" onClick={clear}>
        Maske seçimini temizle
      </button>}
      {busy && <p role="status">Raporla eşleşen maskeler sırayla denetleniyor…</p>}
      {error && <p role="alert">{error}</p>}
      {results && <>
        <p role="status">{verified}/12 maske doğrulandı. {results.skipped > 0 &&
          `Listede olmayan ${results.skipped} dosya okunmadan atlandı.`}</p>
        <details>
          <summary>Açı ve bölgeye göre dosya durumu</summary>
          <ul>
            {proof.views.flatMap(({ bas, yuz }) => [bas, yuz]).map(({ artifact }) => {
              const mask = results.masks.get(artifact.fileName);
              const status = mask?.kind === "verified" ? "Doğrulandı" : mask?.kind === "duplicate" ?
                "Birden çok kopya, okunmadı" : mask?.kind === "invalid" ? "Raporla eşleşmedi" : "Seçilmedi";
              return <li key={artifact.fileName} aria-current={artifact.fileName === selectedName ? "true" : undefined}>
                <span>{artifact.label}</span><strong>{status}</strong>
              </li>;
            })}
          </ul>
        </details>
      </>}
    </section>
    <section aria-label="Seçili açının silüet farkı" className="story-portrait-silhouette-measurement">
    {children}
    {selected?.kind === "verified" ?
      <VerifiedBatchMask key={selectedName} blob={selected.blob} label={region.artifact.label} /> :
      !busy && <SheetPng key={selectedName} name="Silüet farkı" view={region.artifact}
        verify={file => inspectPortraitSilhouettePng(file, region)} />}
    </section>
  </>;
}

function VerifiedBatchMask({ blob, label }: { blob: Blob; label: string }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return failed ? <p role="alert">Doğrulanmış PNG tarayıcıda tekrar açılamadı.</p> : url ? <figure className="story-portrait-batch-mask">
    <img src={url} alt={label} width={320} height={320} onError={() => setFailed(true)} />
    <figcaption>{label} · toplu seçimde doğrulandı</figcaption>
  </figure> : null;
}

function PortraitEditionFrame({ frame, before, after }: {
  frame: PortraitSheetEditionPair["angles"][number];
  before: ReadOnlyPortraitSheet; after: ReadOnlyPortraitSheet;
}) {
  const [beforeUrl, setBeforeUrl] = useState("");
  const [afterUrl, setAfterUrl] = useState("");
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function readyBefore(url: string) {
    setBeforeUrl(url);
    if (!url) setOpened(false);
  }
  function readyAfter(url: string) {
    setAfterUrl(url);
    if (!url) setOpened(false);
  }
  function toggle() {
    if (!beforeUrl || !afterUrl) return;
    if (opened) trigger.current?.focus();
    setOpened(!opened);
  }
  const both = Boolean(beforeUrl && afterUrl);
  return <>
    <button className="astral-pill" type="button" ref={trigger} aria-expanded={opened && both}
      onClick={toggle} disabled={!both}>
      {opened && both ? "Tek çerçeveyi kapat" : "İki kareyi tek çerçevede karşılaştır"}
    </button>
    {opened && both && <PortraitWipe beforeUrl={beforeUrl} afterUrl={afterUrl} label={frame.label} />}
    <div className="story-portrait-sheet-compare">
      <fieldset className="story-portrait-sheet-side"><legend>Önce</legend>
        <details><summary>Önce üretim izleri</summary>
          <EditionProvenance proof={before} />
        </details>
        <SheetPng name="Önce" view={frame.before} onReady={readyBefore} />
      </fieldset>
      <fieldset className="story-portrait-sheet-side"><legend>Sonra</legend>
        <details><summary>Sonra üretim izleri</summary>
          <EditionProvenance proof={after} />
        </details>
        <SheetPng name="Sonra" view={frame.after} onReady={readyAfter} />
      </fieldset>
    </div>
  </>;
}

const wipeStops = [0, 25, 50, 75, 100] as const;
type WipeStop = typeof wipeStops[number];

const cropKeys: Readonly<Record<string, DetailDirection>> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
};
const cropButtons = [
  ["left","Sola"],["right","Sağa"],["up","Yukarı"],["down","Aşağı"],
] as const;
const cropNumber = new Intl.NumberFormat("tr-TR",{maximumFractionDigits:1});

function PortraitWipe({ beforeUrl, afterUrl, label }: { beforeUrl: string; afterUrl: string; label: string }) {
  const [percent, setPercent] = useState<WipeStop>(50);
  const [detail, setDetail] = useState(FULL_PORTRAIT_DETAIL);
  const range = useRef<HTMLInputElement>(null);
  const instructions = useId();
  useEffect(() => { range.current?.focus(); }, []);
  const distribution = `Yüzde ${percent} önce, yüzde ${100 - percent} sonra`;
  const detailProjection = projectPortraitDetail(detail);
  const { crop, layout, xPercent, yPercent, viewPercent } = detailProjection;
  const zoomed = detailProjection.source.scale !== "whole";
  const position = `Merkez: soldan %${cropNumber.format(xPercent)}, üstten %${cropNumber.format(yPercent)}. Kaynak karenin yaklaşık %${viewPercent} genişliği görünür.`;
  return <section className="story-portrait-wipe" aria-label="Tek çerçevede portre farkı">
    <h6>{label}</h6>
    <p>Sol taraf önceki kare, sağ taraf sonraki kare. Tek çerçevede ayrımı kaydır; iki dosya da değiştirilmez.</p>
    <label>Önce karesinin görünen yüzdesi
      <input type="range" min={0} max={100} step={25} ref={range} value={percent}
        aria-valuetext={distribution} onChange={event => {
          const value = wipeStops.find(stop => stop === Number(event.currentTarget.value));
          if (value !== undefined) setPercent(value);
        }} />
    </label>
    <div className="story-portrait-wipe-shortcuts" role="group" aria-label="Hızlı karşılaştırma konumları">
      {([[100,"Yalnız önce"],[50,"Yarı yarıya"],[0,"Yalnız sonra"]] as const).map(([value,name]) =>
        <button type="button" className="astral-pill" key={value} aria-pressed={percent === value} onClick={() => setPercent(value)}>
          {name}
        </button>
      )}
    </div>
    <label>İki kareyi birlikte yakınlaştır
      <select aria-label="İki kareyi birlikte yakınlaştır" value={detail.scale}
        onChange={event => {
          const value=event.currentTarget.value;
          setDetail(current=>zoomPortraitDetail(current,value));
        }}>
        {DETAIL_STOPS.map(stop=><option key={stop.id} value={stop.id}>{stop.label}</option>)}
      </select>
    </label>
    <figure>
      <div className="story-portrait-wipe-pixels" data-portrait-wipe-pixels dir="ltr">
        <div className="story-portrait-wipe-layer">
          <img src={afterUrl} width={320} height={320} alt="" aria-hidden="true" style={layout} />
        </div>
        <div className="story-portrait-wipe-layer" data-portrait-wipe-reveal style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}>
          <img src={beforeUrl} width={320} height={320} alt="" aria-hidden="true" data-portrait-wipe-before style={layout} />
        </div>
        {percent > 0 && percent < 100 && <div className="story-portrait-wipe-divider"
          style={{ insetInlineStart: `${percent}%` }} aria-hidden="true" />}
        {zoomed && <button className="story-portrait-wipe-pan" type="button" aria-label="Yakınlaştırılan alanı kare üzerinde taşı"
          aria-describedby={instructions} onClick={event=>{
            // Keyboard activation has no selected point; arrow keys below move deliberately.
            if (!event.detail) return;
            const bounds=event.currentTarget.getBoundingClientRect();
            if (bounds.width<=0 || bounds.height<=0) return;
            const x=(event.clientX-bounds.left)/bounds.width;
            const y=(event.clientY-bounds.top)/bounds.height;
            setDetail(current=>pointPortraitDetail(current,x,y));
          }}
          onKeyDown={event=>{
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.key==="Home") {
              event.preventDefault();
              setDetail(centerPortraitDetail);
            } else if (Object.hasOwn(cropKeys,event.key)) {
              const direction=cropKeys[event.key];
              event.preventDefault();
              setDetail(current=>stepPortraitDetail(current,direction));
            }
          }}/>}
      </div>
      <figcaption>{distribution}.</figcaption>
    </figure>
    {zoomed && <div className="story-portrait-wipe-detail" aria-label="Kare ayrıntı konumu">
      <p id={instructions}>Yeni merkezi kareye dokunarak seç veya kareye odaklanıp ok tuşlarını kullan. Home merkeze döner.</p>
      <div className="story-portrait-wipe-detail-position">
        <svg viewBox="0 0 100 100" width="56" height="56" aria-hidden="true">
          <rect x="1" y="1" width="98" height="98" fill="none" stroke="currentColor" strokeDasharray="4 3" strokeWidth="2"/>
          <rect x={crop.left} y={crop.top} width={crop.width} height={crop.height} data-portrait-wipe-minimap
            fill="none" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        </svg>
        <p role="status" data-portrait-wipe-position>{position}</p>
      </div>
      <div className="story-portrait-wipe-shortcuts" role="group" aria-label="Yakın ayrıntıyı taşı">
        {cropButtons.map(([direction,name])=><button type="button" className="astral-pill" key={direction}
          aria-label={`Kare merkezini ${name.toLocaleLowerCase("tr-TR")} taşı`}
          onClick={()=>setDetail(current=>stepPortraitDetail(current,direction))}>
          {name}
        </button>)}
        <button type="button" className="astral-pill" onClick={()=>setDetail(centerPortraitDetail)}>Ortala</button>
      </div>
      <p>İki PNG aynı görüntü bölgesiyle büyütülür. Bu, ek ayrıntı üretmez veya hizalamayı ölçmez.</p>
    </div>}
  </section>;
}

function EditionProvenance({ proof }: { proof: ReadOnlyPortraitSheet }) {
  return <dl className="story-portrait-sheet-provenance">
    <dt>İnceleme makbuzu izi</dt><dd><code>{proof.manifestSha256}</code></dd>
    <dt>Asıl üretim bildirimi izi</dt><dd><code>{proof.assetManifestSha256}</code></dd>
    <dt>Blender çalışma dosyası izi</dt><dd><code>{proof.blendSha256}</code></dd>
    <dt>Karelerin alındığı GLB izi</dt><dd><code>{proof.glbSha256}</code></dd>
  </dl>;
}

function PortraitSheetCompare({ proof }: { proof: ReadOnlyPortraitSheet }) {
  const [first, setFirst] = useState<PortraitSheetViewId>("on");
  const [second, setSecond] = useState<PortraitSheetViewId>("on-bicim");
  const front = proof.views.find(view => view.id === first)!;
  const alternate = proof.views.find(view => view.id === second)!;

  return <div>
    <p role="status">Teslim izi seçili öyküye ve karaktere ait. Her PNG dosyasını ayrı seç.</p>
    <p>İki farklı açı veya aynı önden görünüşün iki ışığını karşılaştır. Dosya değişirse eski görüntü kaldırılır.</p>
    <EditionProvenance proof={proof} />
    <div className="story-portrait-sheet-compare">
      <SheetSide side="first" view={front} blocked={second} onPick={setFirst} options={proof.views} />
      <SheetSide side="second" view={alternate} blocked={first} onPick={setSecond} options={proof.views} />
    </div>
    <p>PNG eşleşmesi Blender veya Godot’un şu anda çalıştığını doğrulamaz.</p>
  </div>;
}

function SheetSide({ side, view, blocked, onPick, options }: {
  side: Side; view: PortraitSheetView; blocked: PortraitSheetViewId; onPick: (id: PortraitSheetViewId) => void;
  options: readonly PortraitSheetView[];
}) {
  const name = names[side];
  return <fieldset className="story-portrait-sheet-side">
    <legend>{name}</legend>
    <label>{name} açısı
      <select aria-label={`${name} açısı`} value={view.id} onChange={event => {
        const picked = options.find(item => item.id === event.currentTarget.value && item.id !== blocked);
        if (picked) onPick(picked.id);
      }}>
        {options.map(item => <option key={item.id} value={item.id} disabled={item.id === blocked}>{item.label}</option>)}
      </select>
    </label>
    <SheetPng key={view.id} name={name} view={view} />
  </fieldset>;
}

function SheetPng({ name, view, onReady, verify }: {
  name: string; view: PortraitSheetView; onReady?: (url: string) => void; verify?: (file: File)=>Promise<Blob>;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const live = useRef({ generation: 0, url: "" });

  function retire() {
    const current = live.current;
    current.generation++;
    if (current.url) URL.revokeObjectURL(current.url);
    current.url = "";
    return current.generation;
  }

  useEffect(() => () => { retire(); }, []);

  async function load(file: File | undefined) {
    const ticket = retire();
    onReady?.("");
    setError("");
    setBusy(Boolean(file));
    setUrl("");
    if (!file) return;
    try {
      const picture = await (verify ? verify(file) : inspectPortraitSheetPng(file, view));
      if (ticket !== live.current.generation) return;
      const verifiedUrl = URL.createObjectURL(picture);
      live.current.url = verifiedUrl;
      setUrl(verifiedUrl);
    } catch (reason) {
      if (ticket === live.current.generation) {
        setError(reason instanceof Error ? reason.message : "Seçilen portre karesi okunamadı.");
      }
    } finally {
      if (ticket === live.current.generation) setBusy(false);
    }
  }

  function cannotDecode(candidate: string) {
    if (candidate !== live.current.url) return;
    retire();
    onReady?.("");
    setUrl("");
    setError("İzi eşleşse de PNG tarayıcıda açılamadı.");
  }

  function confirmDecode(candidate: string, image: HTMLImageElement) {
    if (candidate !== live.current.url) return;
    if (image.naturalWidth !== view.width || image.naturalHeight !== view.height) cannotDecode(candidate);
    else onReady?.(candidate);
  }

  return <>
    <p>Beklenen dosya: <code>{view.fileName}</code></p>
    <label>{name} PNG dosyası
      <input type="file" accept=".png,image/png" aria-label={`${name} PNG dosyası`}
        onChange={event => {
          void load(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
    </label>
    {busy && <p role="status">PNG boyutu ve dosya izi denetleniyor…</p>}
    {error && <p role="alert">{error}</p>}
    {url && <figure>
      <img src={url} alt={name === "Önce" || name === "Sonra" ? name + " · " + view.label : view.label} width={view.width} height={view.height} onLoad={event => confirmDecode(url, event.currentTarget)} onError={() => cannotDecode(url)} />
      <figcaption>{view.label} · {view.width} × {view.height} · makbuzla eşleşen PNG</figcaption>
    </figure>}
  </>;
}
