import { useEffect, useRef, useState } from "react";
import {
  LAMP_BOUNDS, LAMP_FIELD_LABELS, LAMP_LIMIT, LAMP_TONES, inspectLampPlan, lampKeepout, makeLampReceipt, nextLamp, readLampDraft, readLampStory,
  type Lamp, type LampDraft, type LampReceipt, type LampStory,
} from "../spatial/storyLampDraft";
import "./localStoryLamps.css";

const empty = (room: string): LampDraft => ({ surum: 1, mekan: room, lambalar: [] });
type Editing = { current: LampDraft; undo: readonly LampDraft[]; redo: readonly LampDraft[] };
const initial = (current: LampDraft): Editing => ({ current, undo: [], redo: [] });

export default function LocalStoryLampAuthoring({ bytes }: { bytes: ArrayBuffer }) {
  const [open, setOpen] = useState(false);
  return <section className="aura-lamp-authoring" aria-label="Öykü mekânı ışıkları">
    <h5>Öykü mekânı ışıkları</h5>
    <p>Ayaklı lambaların yerini, rengini ve erişimini ayrı bir yerel planda düzenle.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Işık atölyesini kapat" : "Işık atölyesini aç"}
    </button>
    {open && <LampSource bytes={bytes} />}
  </section>;
}

function LampSource({ bytes }: { bytes: ArrayBuffer }) {
  try {
    return <LampStudio story={readLampStory(bytes)} bytes={bytes} />;
  } catch (error) {
    return <p role="status">{error instanceof Error ? error.message : "Öykü ışık planına açılamadı."}</p>;
  }
}

function LampStudio({ story, bytes }: { story: LampStory; bytes: ArrayBuffer }) {
  const [editing, setEditing] = useState(() => initial(empty(story.rooms[0].id)));
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<LampReceipt | null>(null);
  const epoch = useRef(0);
  const url = useRef("");
  const roomSelect = useRef<HTMLSelectElement>(null);
  const nextFocus = useRef(false);
  const { current } = editing;
  const lamp = current.lambalar.find(item => item.id === selected) ?? current.lambalar[0];
  const issues = inspectLampPlan(current, story);
  const candidate = nextLamp(current, story);
  const tone = lamp ? LAMP_TONES[lamp.renk].label : "";

  function revoke() {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = "";
  }
  useEffect(() => () => { epoch.current++; revoke(); }, []);
  useEffect(() => {
    if (nextFocus.current) {
      nextFocus.current = false;
      roomSelect.current?.focus();
    }
  }, [current]);

  function invalidate() {
    revoke();
    setReceipt(null);
    setBusy(false);
    setStatus("");
    return ++epoch.current;
  }
  function apply(next: LampDraft) {
    invalidate();
    setEditing({ current: next, undo: [...editing.undo.slice(-19), current], redo: [] });
  }
  function step(redo: boolean) {
    const next = (redo ? editing.redo : editing.undo).at(-1);
    if (!next) return;
    invalidate();
    setEditing(redo
      ? { current: next, undo: [...editing.undo, current], redo: editing.redo.slice(0, -1) }
      : { current: next, undo: editing.undo.slice(0, -1), redo: [...editing.redo, current] });
  }
  function add(next: Lamp) {
    apply({ ...current, lambalar: [...current.lambalar, next] });
    setSelected(next.id);
  }
  function edit(patch: Partial<Lamp>) {
    if (!lamp) return;
    apply({ ...current, lambalar: current.lambalar.map(item => item.id === lamp.id ? { ...item, ...patch } : item) });
  }
  function remove() {
    if (!lamp) return;
    nextFocus.current = true;
    apply({ ...current, lambalar: current.lambalar.filter(item => item.id !== lamp.id) });
  }
  function report(ticket: number, error: unknown) {
    if (ticket === epoch.current) setStatus(error instanceof Error ? error.message : "Işık planı incelenemedi.");
  }
  async function load(file: File) {
    const ticket = invalidate();
    setBusy(true);
    try {
      if (!file.size || file.size > LAMP_LIMIT) throw Error("Işık planı boş veya dosya boyutu sınırı dışında.");
      const next = readLampDraft(await file.arrayBuffer(), story);
      if (ticket !== epoch.current) return;
      apply(next);
      setSelected(next.lambalar[0].id);
      setStatus("Işık planı açıldı. Yerel üretim yapılmadı.");
    } catch (error) { report(ticket, error); }
    finally { if (ticket === epoch.current) setBusy(false); }
  }
  async function review() {
    const ticket = invalidate();
    setBusy(true);
    try {
      const checked = await makeLampReceipt(current, bytes);
      if (ticket !== epoch.current) return;
      setReceipt(checked);
      setStatus("Işık ve öykü izleri hazır. İndirme, üretim onayı değildir.");
    } catch (error) { report(ticket, error); }
    finally { if (ticket === epoch.current) setBusy(false); }
  }
  function save() {
    if (!receipt) return;
    revoke();
    url.current = URL.createObjectURL(new Blob([receipt.bytes], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url.current;
    anchor.download = "oyku-isik-plani.json";
    anchor.click();
  }

  return <div className="aura-lamp-studio">
    <label className="aura-stage-field">Işık düzenlenen mekân
      <select ref={roomSelect} value={current.mekan} disabled={busy} onChange={event => apply(empty(event.currentTarget.value))}>
        {story.rooms.map(room => <option value={room.id} key={room.id}>{room.label}</option>)}
      </select>
    </label>
    {current.lambalar.length > 0 && <p>Mekân değişirse boş plan açılır. Önceki plana “Işığı geri al” ile dönebilirsin.</p>}
    <LampMap lamps={current.lambalar} keepout={lampKeepout(current, story)} selected={lamp?.id} />
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={busy || !candidate}
        onClick={() => candidate && add(candidate)}>Ayaklı lamba ekle</button>
    </div>
    {lamp && <fieldset disabled={busy}>
      <legend>Seçili lamba</legend>
      <label className="aura-stage-field">Düzenlenen lamba
        <select value={lamp.id} onChange={event => setSelected(event.currentTarget.value)}>
          {current.lambalar.map((item, index) => <option key={item.id} value={item.id}>{index + 1}. lamba · {item.id}</option>)}
        </select>
      </label>
      <div className="aura-stage-controls">
        {(Object.keys(LAMP_FIELD_LABELS) as (keyof typeof LAMP_FIELD_LABELS)[]).map(field => {
          const label = LAMP_FIELD_LABELS[field];
          const [min, max] = LAMP_BOUNDS[field];
          return <label className="aura-stage-field" key={field}>{label}
            <input aria-label={label} type="range" min={min} max={max} value={lamp[field]}
              onChange={event => edit({ [field]: event.currentTarget.valueAsNumber })} />
            <output>{lamp[field]}</output>
          </label>;
        })}
        <label className="aura-stage-field">Işık rengi
          <select value={lamp.renk} onChange={event => edit({ renk: event.currentTarget.value as Lamp["renk"] })}>
            {(Object.keys(LAMP_TONES) as Lamp["renk"][]).map(key =>
              <option key={key} value={key}>{LAMP_TONES[key].label}</option>)}
          </select>
        </label>
      </div>
      <p>{tone} · güç {lamp.guc} · menzil {lamp.menzil_cm} cm</p>
      <button className="astral-pill" type="button" onClick={remove}>Seçili lambayı kaldır</button>
    </fieldset>}
    {issues.length > 0 && current.lambalar.length > 0 && <ul aria-label="Işık yerleşimi sorunları">
      {issues.map(issue => <li key={issue}>{issue}</li>)}
    </ul>}
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={busy || !editing.undo.length} onClick={() => step(false)}>Işığı geri al</button>
      <button className="astral-pill" type="button" disabled={busy || !editing.redo.length} onClick={() => step(true)}>Işığı yinele</button>
      <button className="astral-pill" type="button" disabled={busy || !!issues.length} onClick={() => void review()}>Işık planını incele</button>
      <button className="astral-pill" type="button" disabled={!receipt} onClick={save}>İncelenen ışık planını indir</button>
    </div>
    <label className="aura-stage-field">Yerel ışık planı aç
      <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void load(file);
      }} />
    </label>
    <p role="status">{busy ? "Yerel ışık planı inceleniyor…" : status}</p>
    {receipt && <>
      <dl className="aura-stage-receipt">
        <dt>Öykü izi (SHA-256)</dt><dd><code data-lamp="story">{receipt.storyHash}</code></dd>
        <dt>Işık planı izi (SHA-256)</dt><dd><code data-lamp="plan">{receipt.planHash}</code></dd>
      </dl>
      <p>Yerel öykü üreticisinde indirilen dosyayı <code>--isik-plani</code>, yalnız onayladığın izi
        <code> --isik-onayi</code> ile ver. Bu panel Blender veya Godot’u başlatmaz.</p>
    </>}
  </div>;
}

function LampMap({ lamps, keepout, selected }: {
  lamps: readonly Lamp[]; keepout: ReturnType<typeof lampKeepout>; selected?: string;
}) {
  return <figure className="aura-lamp-map">
    <svg viewBox="-253 -155 506 280" role="img" aria-label="Lamba yerleşiminin üstten şeması">
      <rect x={-220} y={-120} width={440} height={210} className="aura-lamp-frame" />
      {keepout.map((item, index) => <rect key={index} data-lamp-keepout={index} x={item.x1} y={-item.y2}
        width={item.x2 - item.x1} height={item.y2 - item.y1} className="aura-lamp-keepout" />)}
      <path d="M-220 0H220M0-120V90" className="aura-lamp-axis"/>
      {lamps.map((item, index) => <g data-lamp-position={item.id} key={item.id} transform={`translate(${item.x_cm} ${-item.y_cm})`}>
        <circle r={item.id === selected ? 25 : 19} fill={LAMP_TONES[item.renk].swatch} />
        <text y="8" textAnchor="middle">{index + 1}</text>
      </g>)}
    </svg>
    <figcaption>Koyu alanlar sabit mobilyaya ayrılmıştır. Oyuncu aralıkları yerel üretimde ayrıca denetlenir. Bu şema gerçek ışığı göstermez.</figcaption>
  </figure>;
}
