import { useEffect, useRef, useState } from "react";
import {
  BENCH_DIMENSIONS, BENCH_FINISH, BENCH_LABELS, BENCH_LIMIT, benchFootprint, benchLampConflict, drawerTravel,
  inspectBenchDraft, makeBenchReceipt, newBenchDraft, readBenchDraft, readBenchRooms,
  type Bench, type BenchDraft, type BenchReceipt, type BenchRoom,
} from "../spatial/storyBenchDraft";
import { LAMP_LIMIT, LAMP_TONES, readLampDraft, readLampStory, type LampDraft } from "../spatial/storyLampDraft";
import "./localStoryBench.css";

const NAMES = Object.keys(BENCH_DIMENSIONS) as (keyof typeof BENCH_DIMENSIONS)[];
const message = (error: unknown) => error instanceof Error ? error.message : "Yerel tezgâh planı incelenemedi.";
type Timeline = Readonly<{ current: BenchDraft; past: readonly BenchDraft[]; future: readonly BenchDraft[] }>;
const timeline = (current: BenchDraft): Timeline => ({ current, past: [], future: [] });
const title = "Atölye tezgâhı ve çekmeceler";

export default function LocalStoryBenchAuthoring({ bytes }: { bytes: ArrayBuffer }) {
  const [open, setOpen] = useState(false);
  return <section className="aura-bench-card" aria-label={title}>
    <h5>{title}</h5>
    <p>Atölyeye ölçüsü değişebilen bir onarım tezgâhı ve ayrı hareket eden çekmeceler yerleştir.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {open ? "Tezgâh atölyesini kapat" : "Tezgâh atölyesini aç"}
    </button>
    {open && <BenchSource bytes={bytes} />}
  </section>;
}

function BenchSource({ bytes }: { bytes: ArrayBuffer }) {
  try {
    const rooms = readBenchRooms(bytes);
    return rooms.length > 0
      ? <BenchStudio rooms={rooms} source={bytes} />
      : <p role="status">Bu öyküde tezgâh yerleştirilebilecek bir atölye yok.</p>;
  } catch (error) {
    return <p role="status">{message(error)}</p>;
  }
}

function BenchStudio({ rooms, source }: { rooms: readonly BenchRoom[]; source: ArrayBuffer }) {
  const [drafting, setDrafting] = useState(() => timeline(newBenchDraft(rooms[0].id)));
  const [preview, setPreview] = useState<readonly number[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [receipt, setReceipt] = useState<BenchReceipt | null>(null);
  const [comparison, setComparison] = useState<LampDraft | null>(null);
  const [lampStatus, setLampStatus] = useState("");
  const lampEpoch = useRef(0);
  const epoch = useRef(0);
  const activeUrl = useRef("");
  const { current } = drafting;
  const bench = current.tezgah;
  const travel = drawerTravel(bench, preview);
  const comparedLamps = comparison?.mekan === current.mekan ? comparison.lambalar : [];
  const conflicts = comparedLamps.filter(lamp => benchLampConflict(bench, lamp));
  function cleanURL() {
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
    activeUrl.current = "";
  }
  useEffect(() => () => { epoch.current++; lampEpoch.current++; cleanURL(); }, []);
  function invalidate() {
    cleanURL();
    setReceipt(null);
    setStatus("");
    setBusy(false);
    return ++epoch.current;
  }
  function apply(next: BenchDraft, reset: boolean) {
    invalidate();
    setDrafting({ current: next, past: [...drafting.past.slice(-19), current], future: [] });
    if (reset) setPreview([]);
  }
  function edit(patch: Partial<Bench>) {
    const next = { ...current, tezgah: { ...bench, ...patch } };
    apply(next, false);
    // Trim removed drawers rather than restoring hidden positions if re-added.
    setPreview(old => drawerTravel(next.tezgah, old));
  }
  function step(redo: boolean) {
    const next = (redo ? drafting.future : drafting.past).at(-1);
    if (!next) return;
    invalidate();
    setPreview([]);
    setDrafting(redo
      ? { current: next, past: [...drafting.past, current], future: drafting.future.slice(0, -1) }
      : { current: next, past: drafting.past.slice(0, -1), future: [...drafting.future, current] });
  }
  async function load(file: File) {
    const ticket = invalidate();
    setBusy(true);
    try {
      if (!file.size || file.size > BENCH_LIMIT) throw Error("Tezgâh planı boş veya 8 KiB sınırını aşıyor.");
      const next = readBenchDraft(await file.arrayBuffer(), rooms);
      if (ticket !== epoch.current) return;
      apply(next, true);
      setStatus("Yerel tezgâh açıldı. Önizleme konumları kapalı başladı.");
    } catch (error) { if (ticket === epoch.current) setStatus(message(error)); }
    finally { if (ticket === epoch.current) setBusy(false); }
  }
  async function loadLampComparison(file: File) {
    const ticket = ++lampEpoch.current;
    setComparison(null);
    setLampStatus("Işık planı yerelde okunuyor…");
    try {
      if (!file.size || file.size > LAMP_LIMIT) throw Error("Işık planı boş veya 8 KiB sınırını aşıyor.");
      const next = readLampDraft(await file.arrayBuffer(), readLampStory(source));
      if (ticket !== lampEpoch.current) return;
      setComparison(next);
      setLampStatus("Işık planı yalnız karşılaştırma için açıldı.");
    } catch (reason) { if (ticket === lampEpoch.current) setLampStatus(message(reason)); }
  }
  async function review() {
    const ticket = invalidate();
    setBusy(true);
    try {
      const next = await makeBenchReceipt(current, source);
      if (ticket !== epoch.current) return;
      setReceipt(next);
      setStatus("Tezgâh ve öykü izleri hazır. İndirme, üretim onayı değildir.");
    } catch (error) { if (ticket === epoch.current) setStatus(message(error)); }
    finally { if (ticket === epoch.current) setBusy(false); }
  }
  function save() {
    if (!receipt) return;
    cleanURL();
    activeUrl.current = URL.createObjectURL(new Blob([receipt.bytes], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = activeUrl.current;
    anchor.download = "oyku-tezgahi.json";
    anchor.click();
  }

  let error = "";
  try { inspectBenchDraft(current, rooms); } catch (reason) { error = message(reason); }
  return <div className="aura-bench-studio">
    <fieldset disabled={busy}>
      <legend>Atölye, konum ve ölçüler</legend>
      <label className="aura-stage-field">Tezgâhın mekânı
        <select value={current.mekan} onChange={event => apply({ ...current, mekan: event.currentTarget.value }, true)}>
          {rooms.map(room => <option value={room.id} key={room.id}>{room.label}</option>)}
        </select>
      </label>
      <div className="aura-stage-controls">
        {NAMES.map(field => {
          const label = BENCH_LABELS[field];
          const [min, max] = BENCH_DIMENSIONS[field];
          return <label className="aura-stage-field" key={field}>{label}
            <input aria-label={label} type="range" min={min} max={max} value={bench[field]}
              onChange={event => edit({ [field]: event.currentTarget.valueAsNumber })} />
            <output>{bench[field]}</output>
          </label>;
        })}
        <label className="aura-stage-field">Tezgâh yüzeyi
          <select value={bench.renk} onChange={event => edit({ renk: event.currentTarget.value as Bench["renk"] })}>
            {(Object.keys(BENCH_FINISH) as Bench["renk"][]).map(key =>
              <option value={key} key={key}>{BENCH_FINISH[key].label}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
    <fieldset>
      <legend>Yerel ışıkla karşılaştır</legend>
      <p>İsteğe bağlı: ışık dosyasını açarak tam açık çekmecenin boşluğunu denetle. Işık planı tezgâh dosyasına eklenmez.</p>
      <label className="aura-stage-field">Karşılaştırılacak ışık planı
        <input type="file" accept=".json,application/json" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void loadLampComparison(file);
        }} />
      </label>
      {comparison && <button className="astral-pill" type="button" onClick={() => {
        lampEpoch.current++; setComparison(null); setLampStatus("");
      }}>Işık karşılaştırmasını kaldır</button>}
      <p role="status">{lampStatus}</p>
      {comparison && (comparison.mekan !== current.mekan
        ? <p>Işıklar başka bir öykü mekânında.</p>
        : conflicts.length
          ? <p role="alert">Tam açık çekmece için yaklaşan lambalar: {conflicts.map(lamp => lamp.id).join(", ")}.</p>
          : <p>Açık çekmece alanında bu plandaki lambalarla çakışma yok.</p>)}
    </fieldset>
    <BenchDiagram bench={bench} travel={travel} lamps={comparedLamps} />
    <fieldset>
      <legend>Çekmece hareketi önizlemesi</legend>
      <p>Her çekmeceyi ayrı dene. Bu geçici konumlar üretim dosyasına yazılmaz.</p>
      <div className="aura-stage-controls">
        {travel.map((value, index) => {
          const label = `${index + 1}. çekmece önizlemesi (cm)`;
          return <label className="aura-stage-field" key={index}>{label}
            <input aria-label={label} type="range" min={0} max={bench.acilim_cm} value={value}
              onChange={event => {
                const cm = event.currentTarget.valueAsNumber;
                setPreview(travel.map((old, i) => i === index ? cm : old));
              }} />
            <output>{value} / {bench.acilim_cm} cm</output>
          </label>;
        })}
      </div>
      <button className="astral-pill" type="button" disabled={travel.every(value => !value)}
        onClick={() => setPreview([])}>Önizlemede hepsini kapat</button>
    </fieldset>
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={busy || !drafting.past.length} onClick={() => step(false)}>Tezgâhı geri al</button>
      <button className="astral-pill" type="button" disabled={busy || !drafting.future.length} onClick={() => step(true)}>Tezgâhı yinele</button>
      <button className="astral-pill" type="button" disabled={busy || !!error} onClick={() => void review()}>Tezgâh planını incele</button>
      <button className="astral-pill" type="button" disabled={!receipt} onClick={save}>İncelenen tezgâh planını indir</button>
    </div>
    <label className="aura-stage-field">Yerel tezgâh planı aç
      <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void load(file);
      }} />
    </label>
    {error && <p role="alert">{error}</p>}
    <p role="status">{busy ? "Yerel tezgâh planı inceleniyor…" : status}</p>
    {receipt && <>
      <dl className="aura-stage-receipt">
        <dt>Öykü izi (SHA-256)</dt><dd><code data-bench="story">{receipt.storyHash}</code></dd>
        <dt>Tezgâh planı izi (SHA-256)</dt><dd><code data-bench="plan">{receipt.planHash}</code></dd>
      </dl>
      <p>Yerel öykü üreticisinde dosyayı <code>--tezgah-plani</code>, yalnız onayladığın izi
        <code> --tezgah-onayi</code> ile ver. Bu panel Blender veya Godot’u başlatmaz.</p>
    </>}
  </div>;
}

function BenchDiagram({ bench, travel, lamps }: { bench: Bench; travel: readonly number[]; lamps: LampDraft["lambalar"] }) {
  const { front, back, left, right, opened } = benchFootprint(bench, travel);
  const color = BENCH_FINISH[bench.renk].preview;
  return <figure className="aura-bench-map">
    <svg viewBox={lamps.length ? "-242 -145 505 263" : "-45 -112 303 200"} role="img" aria-label="Tezgâhın ve çekmecelerin üstten hareket şeması">
      <rect x={lamps.length ? -240 : -44} y={lamps.length ? -143 : -110} width={lamps.length ? 501 : 301}
        height={lamps.length ? 259 : 197} rx="8" className="aura-bench-paper" />
      <path d="M0 -110V86M-44 0H257" className="aura-bench-axis" />
      <rect x={left} y={-back} width={right - left} height={back - front} fill={color} className="aura-bench-body" />
      {travel.map((value, index) => {
        const inset = (right - left) * .27 * (travel.length - index - 1) / travel.length;
        return <path key={index} data-bench-drawer={index + 1} data-travel={value}
          d={`M${left + 3 + inset} ${-front}v${value}H${right - 3 - inset}v${-value}`}
          className="aura-bench-drawer" />;
      })}
      {lamps.map(lamp => <circle key={lamp.id} data-bench-lamp={lamp.id} data-conflict={benchLampConflict(bench, lamp)}
        cx={lamp.x_cm} cy={-lamp.y_cm} r="7" strokeWidth="2" fill={LAMP_TONES[lamp.renk].swatch} className="aura-bench-lamp" />)}
      <line x1={left} x2={right} y1={-opened} y2={-opened} className="aura-bench-radius" />
    </svg>
    <figcaption>Üstten şema: kesik çizgi en ileri çekmeceyi gösterir. Yerel üretim, aynı odaya konan lambaların çekmeceyle çakışmasını ayrıca denetler.</figcaption>
  </figure>;
}
