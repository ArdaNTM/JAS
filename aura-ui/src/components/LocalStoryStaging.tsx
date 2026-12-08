import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { STORY_LIMIT } from "../spatial/storyCostumeDraft";
import {
  ACTOR_FIELDS, CAMERA_FIELDS, STAGING_LIMIT, inspectStage, makeStageReceipt, readStageDraft, readStagingStory,
  seedStage, type StageDraft, type StageReceipt, type StageReport, type StagingStory,
} from "../spatial/storyStagingDraft";
import "./localStoryStaging.css";

const ACTOR_LABELS = { x_cm: "Sağ / sol (cm)", y_cm: "Derinlik (cm)", yon: "Bakış yönü (°)" };
const CAMERA_LABELS = {
  x_cm: "Kamera sağ / sol (cm)", y_cm: "Kamera derinliği (cm)", z_cm: "Kamera yüksekliği (cm)",
  hedef_x_cm: "Hedef sağ / sol (cm)", hedef_y_cm: "Hedef derinliği (cm)",
  hedef_z_cm: "Hedef yüksekliği (cm)", aci: "Dikey görüş açısı (°)",
};
type Editing = Readonly<{ current: StageDraft; history: readonly StageDraft[]; future: readonly StageDraft[] }>;
type Source = Readonly<{ story: StagingStory; bytes: ArrayBuffer }>;
const start = (current: StageDraft): Editing => ({ current, history: [], future: [] });
const err = (error: unknown) => error instanceof Error ? error.message : "Yerel mizansen dosyası okunamadı.";

export default function LocalStoryStaging({ blocked = false }: { blocked?: boolean }) {
  const available = useContext(DrawerImageVisibility) && !blocked;
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!available) setOpen(false); }, [available]);
  return <section className="astral-card" aria-label="Öykü mizansen atölyesi">
    <h3>Öykü mizansen atölyesi</h3>
    <p>Bir mekândaki oyuncuları yerleştir, bakış yönlerini ve kamera karesini düzenle.</p>
    <button className="astral-pill" type="button" disabled={!available} aria-expanded={available && open}
      onClick={() => setOpen(value => !value)}>{open ? "Mizansen atölyesini kapat" : "Mizansen atölyesini aç"}</button>
    {available && open && <StageStudio />}
  </section>;
}

function Pick({ title, disabled, select }: { title: string; disabled?: boolean; select: (file: File) => void }) {
  return <label className="aura-stage-field">{title}
    <input type="file" accept=".json,application/json" disabled={disabled} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) select(file);
    }} />
  </label>;
}

function StageStudio() {
  const [source, setSource] = useState<Source | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [actor, setActor] = useState("");
  const [receipt, setReceipt] = useState<StageReceipt | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const lastDownload = useRef<string | null>(null);
  const stage = editing?.current;
  const report = source && stage ? inspectStage(source.story, stage) : null;
  const selected = stage?.oyuncular.find(row => row.karakter === actor) ?? stage?.oyuncular[0];
  function revoke() {
    if (lastDownload.current) URL.revokeObjectURL(lastDownload.current);
    lastDownload.current = null;
  }
  useEffect(() => () => { epoch.current++; revoke(); }, []);
  function invalidate() {
    const current = ++epoch.current;
    revoke();
    setReceipt(null);
    setBusy(false);
    setNote("");
    return current;
  }
  function commit(value: StageDraft) {
    invalidate();
    setEditing(prev => prev ? { current: value, history: [...prev.history.slice(-23), prev.current], future: [] } : start(value));
  }
  function step(redo: boolean) {
    if (!editing) return;
    const value = (redo ? editing.future : editing.history).at(-1);
    if (!value) return;
    invalidate();
    setEditing(redo
      ? { current: value, history: [...editing.history, editing.current], future: editing.future.slice(0, -1) }
      : { current: value, history: editing.history.slice(0, -1), future: [...editing.future, editing.current] });
    setActor(value.oyuncular[0].karakter);
  }
  async function pickStory(file: File) {
    const at = invalidate();
    setBusy(true);
    try {
      if (!file.size || file.size > STORY_LIMIT) throw Error("Öykü dosyası boş veya 32 KiB sınırını aşıyor.");
      const bytes = await file.arrayBuffer();
      const story = readStagingStory(bytes);
      if (at !== epoch.current) return;
      const initial = seedStage(story, story.rooms[0].id);
      setSource({ story, bytes });
      setEditing(start(initial));
      setActor(initial.oyuncular[0].karakter);
      setNote("Öykü açıldı. Yerleşimi ve kamera karesini incele.");
    } catch (error) {
      if (at === epoch.current) setNote(err(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  async function pickPlan(file: File) {
    if (!source) return;
    const at = invalidate();
    setBusy(true);
    try {
      if (!file.size || file.size > STAGING_LIMIT) throw Error("Mizansen dosyası boş veya 8 KiB sınırını aşıyor.");
      const value = readStageDraft(await file.arrayBuffer(), source.story);
      if (at !== epoch.current) return;
      commit(value);
      setActor(value.oyuncular[0].karakter);
      setNote("Mizansen açıldı. Kadrajı ve aralıkları yeniden incele.");
    } catch (error) {
      if (at === epoch.current) setNote(err(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  async function review() {
    if (!source || !stage) return;
    const at = invalidate();
    setBusy(true);
    try {
      const value = await makeStageReceipt(stage, source.bytes);
      if (at !== epoch.current) return;
      setReceipt(value);
      setNote("Dosya izleri hazır. 3B üretim için ayrıca yerel onay verilir.");
    } catch (error) {
      if (at === epoch.current) setNote(err(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  function save() {
    if (!receipt) return;
    revoke();
    const href = URL.createObjectURL(new Blob([receipt.bytes], { type: "application/json" }));
    lastDownload.current = href;
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "oyku-mizanseni.json";
    anchor.click();
  }
  return <div className="aura-stage">
    <p>Dosyalar yalnızca bu panelde okunur. Panel kapanınca indirmediğin değişiklikler silinir.</p>
    <div className="aura-stage-controls">
      <Pick title="Mizansen için öykü dosyası seç" select={file => void pickStory(file)} />
      <Pick title="Mizansen taslağı seç" disabled={!source || busy} select={file => void pickPlan(file)} />
    </div>
    {source && stage && selected && report && <>
      <h4>{source.story.title}</h4>
      <label className="aura-stage-field">Mizansen mekânı
        <select value={stage.mekan} disabled={busy} onChange={event => {
          const value = seedStage(source.story, event.currentTarget.value);
          commit(value);
          setActor(value.oyuncular[0].karakter);
        }}>
          {source.story.rooms.map(room => <option value={room.id} key={room.id}>{room.label}</option>)}
        </select>
      </label>
      <div className="aura-stage-maps">
        <StageMap report={report} stage={stage} selected={selected.karakter} />
        <CameraFrame report={report} selected={selected.karakter} />
      </div>
      <p>Şematik 4:3 önizleme. Çizgiler güvenli kadraj payını gösterir; gerçek kostüm, ışık ve nesne örtüşmesi burada ölçülmez.</p>
      <fieldset disabled={busy}>
        <legend>Oyuncu yerleşimi</legend>
        <label className="aura-stage-field">Düzenlenen oyuncu
          <select value={selected.karakter} onChange={event => setActor(event.currentTarget.value)}>
            {report.frames.map(frame => <option key={frame.actor.id} value={frame.actor.id}>{frame.actor.name}</option>)}
          </select>
        </label>
        <div className="aura-stage-controls">
          {(Object.keys(ACTOR_FIELDS) as (keyof typeof ACTOR_FIELDS)[]).map(key =>
            <Range key={key} label={ACTOR_LABELS[key]} bounds={ACTOR_FIELDS[key]} value={selected[key]} change={value =>
              commit({ ...stage, oyuncular: stage.oyuncular.map(row => row === selected ? { ...row, [key]: value } : row) })} />)}
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Kamera konumu ve hedefi</legend>
        <div className="aura-stage-controls">
          {(Object.keys(CAMERA_FIELDS) as (keyof typeof CAMERA_FIELDS)[]).map(key =>
            <Range key={key} label={CAMERA_LABELS[key]} bounds={CAMERA_FIELDS[key]} value={stage.kamera[key]}
              change={value => commit({ ...stage, kamera: { ...stage.kamera, [key]: value } })} />)}
        </div>
      </fieldset>
      {report.errors.length
        ? <ul aria-label="Yerleşim ve kadraj sorunları">{report.errors.map(issue => <li key={issue}>{issue}</li>)}</ul>
        : <p>Bütün oyuncular kadrajda ve aralıklar en az 75 cm.</p>}
      <div className="aura-stage-actions">
        <button className="astral-pill" type="button" disabled={busy || !editing?.history.length} onClick={() => step(false)}>Mizanseni geri al</button>
        <button className="astral-pill" type="button" disabled={busy || !editing?.future.length} onClick={() => step(true)}>Mizanseni yinele</button>
        <button className="astral-pill" type="button" disabled={busy || !!report.errors.length} onClick={() => void review()}>Mizanseni incele</button>
        <button className="astral-pill" type="button" disabled={!receipt} onClick={save}>İncelenen mizanseni indir</button>
      </div>
      {receipt && <dl className="aura-stage-receipt">
        <dt>Öykü izi (SHA-256)</dt><dd><code data-stage="story">{receipt.storyHash}</code></dd>
        <dt>Mizansen izi (SHA-256)</dt><dd><code data-stage="plan">{receipt.planHash}</code></dd>
      </dl>}
    </>}
    <p role="status">{busy ? "Yerel dosya inceleniyor…" : note}</p>
  </div>;
}

function Range({ label, bounds, value, change }: {
  label: string; bounds: readonly [number, number]; value: number; change: (value: number) => void;
}) {
  return <label className="aura-stage-field">
    <span>{label}: <strong>{value}</strong></span>
    <input aria-label={label} type="range" min={bounds[0]} max={bounds[1]} value={value}
      onChange={event => change(event.currentTarget.valueAsNumber)} />
  </label>;
}

function StageMap({ report, stage, selected }: { report: StageReport; stage: StageDraft; selected: string }) {
  const x = (cm: number) => 144 + cm * .19;
  const y = (cm: number) => 12 - (cm + 105) * .19;
  return <figure>
    <svg viewBox="0 0 288 168" role="img" aria-label="Ölçekli üstten oyuncu yerleşimi">
      <rect x={x(-210)} y={y(-105)} width={x(210) - x(-210)} height={y(-210) - y(-105)} className="stage-zone" />
      <line x1={x(stage.kamera.x_cm)} y1={y(stage.kamera.y_cm)}
        x2={x(stage.kamera.hedef_x_cm)} y2={y(stage.kamera.hedef_y_cm)} className="stage-aim" />
      <circle cx={x(stage.kamera.x_cm)} cy={y(stage.kamera.y_cm)} r="4" className="stage-camera" />
      {report.frames.map(({ mark, actor, inFrame }, i) => <g key={mark.karakter}
        transform={`translate(${x(mark.x_cm)} ${y(mark.y_cm)})`} data-stage-actor={actor.id}>
        <title>{actor.name}</title>
        <path d="M0 -3 0 -12 M-3 -8 0 -12 3 -8" transform={`rotate(${-mark.yon})`} className="stage-aim" />
        <circle r="5" className={mark.karakter === selected ? "stage-selected" : inFrame ? "stage-marker" : "stage-out"} />
        <text y="3" textAnchor="middle">{i + 1}</text>
      </g>)}
    </svg>
    <figcaption>Üstten yerleşim · nokta: kamera · çizgi: hedef</figcaption>
  </figure>;
}

function CameraFrame({ report, selected }: { report: StageReport; selected: string }) {
  const x = (v: number) => (v + 1) * 144, y = (v: number) => (1 - v) * 108;
  return <figure>
    <svg viewBox="0 0 288 216" role="img" aria-label="Kamera karesi ve oyuncu hacimleri">
      <rect x={x(-.84)} y={y(.80)} width={x(.84) - x(-.84)} height={y(-.80) - y(.80)} className="stage-zone" />
      {report.frames.map(({ box: [left, bottom, right, top], actor, inFrame }, i) => <g key={actor.id}>
        <title>{actor.name}</title>
        <rect x={x(left)} y={y(top)} width={x(right) - x(left)} height={y(bottom) - y(top)}
          className={actor.id === selected ? "stage-selected" : inFrame ? "stage-marker" : "stage-out"} />
        <text x={x((left + right) / 2)} y={y((bottom + top) / 2)} textAnchor="middle">{i + 1}</text>
      </g>)}
    </svg>
    <figcaption>Kamera karesi · numaralar oyuncu sırasını gösterir</figcaption>
    <ol className="aura-stage-legend">{report.frames.map(({ actor, inFrame }) =>
      <li key={actor.id}>{actor.name}{inFrame ? "" : " (kadraj dışında)"}</li>)}</ol>
  </figure>;
}
