import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readBenchRooms, type BenchRoom } from "../spatial/storyBenchDraft";
import {
  WALL_RACK_BIN_TRAVEL_CM, WALL_RACK_DIMENSIONS, WALL_RACK_FINISH, WALL_RACK_HEIGHT_CM,
  WALL_RACK_LIMIT, WALL_RACK_MODS, WALL_RACK_MODULE_GAP_CM, WALL_RACK_BIN_INSET_CM, inspectWallRack, makeWallRackReceipt, moveRackModule, newWallRackDraft,
  rackBinTravel, rackDimensions, readWallRack, type RackField, type RackFinish, type RackModule, type WallRack,
  type WallRackDraft, type WallRackReceipt,
} from "../spatial/storyWallRackDraft";
import "./localStoryWallRack.css";

const readableCm = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const dimensions = Object.entries(WALL_RACK_DIMENSIONS) as [RackField, typeof WALL_RACK_DIMENSIONS[RackField]][];
const modules = Object.entries(WALL_RACK_MODS) as [RackModule, typeof WALL_RACK_MODS[RackModule]][];
const finishes = Object.entries(WALL_RACK_FINISH) as [RackFinish, typeof WALL_RACK_FINISH[RackFinish]][];
const title = "Atölye duvar rafı";
const problem = (error: unknown) => error instanceof Error ? error.message : "Yerel duvar rafı planı okunamadı.";

type History = Readonly<{ current: WallRackDraft; back: readonly WallRackDraft[]; forward: readonly WallRackDraft[] }>;
const initial = (id: string): History => ({ current: newWallRackDraft(id), back: [], forward: [] });
type Report = Readonly<{ busy: boolean; message: string; receipt: WallRackReceipt | null }>;
const blank: Report = { busy: false, message: "", receipt: null };

export default function LocalStoryWallRack({ bytes }: { bytes: ArrayBuffer }) {
  const [open, setOpen] = useState(false);
  return <section className="story-rack-card" aria-label={title}>
    <h5>{title}</h5>
    <p>Çekilir kutuları, dosyalığı ve açık gözleri arka duvar için düzenle.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {open ? "Duvar rafını kapat" : "Duvar rafını aç"}
    </button>
    {open && <RackSource bytes={bytes} />}
  </section>;
}

function RackSource({ bytes }: { bytes: ArrayBuffer }) {
  try {
    const rooms = readBenchRooms(bytes);
    return rooms.length
      ? <RackEditor rooms={rooms} source={bytes} />
      : <p role="status">Bu öyküde duvar rafı yerleştirilebilecek bir atölye yok.</p>;
  } catch (error) {
    return <p role="status">{problem(error)}</p>;
  }
}

function RackEditor({ rooms, source }: { rooms: readonly BenchRoom[]; source: ArrayBuffer }) {
  const [history, setHistory] = useState(() => initial(rooms[0].id));
  const [travel, setTravel] = useState<readonly number[]>([]);
  const [report, setReport] = useState<Report>(blank);
  const mark = useRef(0);
  const downloadUrl = useRef("");
  const moduleInputs = useRef<(HTMLSelectElement | null)[]>([]);
  const movedFocus = useRef<number | null>(null);
  const draft = history.current;
  const { raf } = draft;
  const travels = rackBinTravel(raf, travel);
  const dims = rackDimensions(raf);
  useLayoutEffect(() => {
    const index = movedFocus.current;
    movedFocus.current = null;
    if (index !== null) moduleInputs.current[index]?.focus();
  }, [raf.moduller]);
  const storageCount = raf.moduller.filter(kind => kind === "saklama").length;
  let error = "";
  try { inspectWallRack(draft, rooms); } catch (reason) { error = problem(reason); }

  function revoke() {
    if (!downloadUrl.current) return;
    URL.revokeObjectURL(downloadUrl.current);
    downloadUrl.current = "";
  }
  useEffect(() => () => { mark.current += 1; revoke(); }, []);

  function retire(next = blank) {
    revoke();
    setReport(next);
    return ++mark.current;
  }
  function record(next: WallRackDraft, reset: boolean) {
    setHistory(old => ({ current: next, back: [...old.back.slice(-19), old.current], forward: [] }));
    if (reset) setTravel([]);
  }
  function change(patch: Partial<WallRack>, reset = false) {
    retire();
    record({ ...draft, raf: { ...raf, ...patch } }, reset);
  }
  function reorder(index: number, direction: -1 | 1) {
    const next = moveRackModule(raf.moduller, index, direction);
    if (next === raf.moduller) return;
    const destination = index + direction;
    retire({ ...blank, message: `${WALL_RACK_MODS[raf.moduller[index]].label} ${destination + 1}. bölmeye taşındı.` });
    movedFocus.current = destination;
    record({ ...draft, raf: { ...raf, moduller: next } }, true);
  }
  function reselect(value: string) {
    if (value === draft.mekan) return;
    retire();
    record({ ...draft, mekan: value }, true);
  }
  function step(redo: boolean) {
    const wanted = (redo ? history.forward : history.back).at(-1);
    if (!wanted) return;
    retire();
    setTravel([]);
    setHistory(redo
      ? { current: wanted, back: [...history.back, draft], forward: history.forward.slice(0, -1) }
      : { current: wanted, back: history.back.slice(0, -1), forward: [...history.forward, draft] });
  }
  async function load(file: File) {
    const ticket = retire({ busy: true, message: "Raf dosyası yerelde okunuyor…", receipt: null });
    try {
      if (!file.size || file.size > WALL_RACK_LIMIT) throw Error("Raf dosyası boş veya 8 KiB sınırını aşıyor.");
      const next = readWallRack(await file.arrayBuffer(), rooms);
      if (ticket !== mark.current) return;
      record(next, true);
      setReport({ busy: false, message: "Raf planı açıldı. Kutular önizlemede kapalı.", receipt: null });
    } catch (reason) {
      if (ticket === mark.current) setReport({ busy: false, message: problem(reason), receipt: null });
    }
  }
  async function review() {
    const ticket = retire({ busy: true, message: "Raf ve öykü izleri hesaplanıyor…", receipt: null });
    try {
      const receipt = await makeWallRackReceipt(draft, source);
      if (ticket !== mark.current) return;
      setReport({ busy: false, message: "Raf planı incelendi. İndirmek üretimi başlatmaz.", receipt });
    } catch (reason) {
      if (ticket === mark.current) setReport({ busy: false, message: problem(reason), receipt: null });
    }
  }
  function download() {
    if (!report.receipt) return;
    revoke();
    downloadUrl.current = URL.createObjectURL(new Blob([report.receipt.bytes], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.download = "oyku-duvar-rafi.json";
    anchor.href = downloadUrl.current;
    anchor.click();
  }

  return <div className="story-rack-studio">
    <fieldset disabled={report.busy}>
      <legend>Arka duvarda yer ve yüzey</legend>
      <label className="aura-stage-field">Rafın mekânı
        <select value={draft.mekan} onChange={event => reselect(event.currentTarget.value)}>
          {rooms.map(room => <option value={room.id} key={room.id}>{room.label}</option>)}
        </select>
      </label>
      <div className="aura-stage-controls">
        {dimensions.map(([field, rule]) => <label className="aura-stage-field" key={field}>{rule.label}
          <input type="range" aria-label={rule.label} min={rule.min} max={rule.max} value={raf[field]}
            onChange={event => change({ [field]: event.currentTarget.valueAsNumber })} />
          <output>{raf[field]}</output>
        </label>)}
        <label className="aura-stage-field">Raf yüzeyi
          <select value={raf.renk} onChange={event => change({ renk: event.currentTarget.value as RackFinish })}>
            {finishes.map(([key, finish]) => <option key={key} value={key}>{finish.label}</option>)}
          </select>
        </label>
      </div>
      <p>Rafın üstü yerden {readableCm.format(dims.top)} cm; derinliği {dims.wall - dims.front} cm.</p>
    </fieldset>

    <fieldset disabled={report.busy}>
      <legend>Soldan sağa raf bölmeleri</legend>
      <p>İki veya üç bölme kullan. En az birinin çekilir kutu olması gerekir.</p>
      <ol className="story-rack-order">
        {raf.moduller.map((kind, index) => {
          const label = `${index + 1}. raf bölmesi`;
          return <li key={index}>
            <label className="aura-stage-field">{label}
              <select ref={node => { moduleInputs.current[index] = node; }} value={kind} onChange={event => {
                const next = event.currentTarget.value as RackModule;
                change({ moduller: raf.moduller.map((old, i) => i === index ? next : old) }, true);
              }}>
                {modules.map(([value, name]) => <option key={value} value={value}>{name.label}</option>)}
              </select>
            </label>
            <div className="story-rack-reorder">
              <button type="button" className="astral-pill" disabled={index === 0} aria-label={`${label}: sola taşı`}
                onClick={() => reorder(index, -1)}>Sola</button>
              <button type="button" className="astral-pill" disabled={index === raf.moduller.length - 1} aria-label={`${label}: sağa taşı`}
                onClick={() => reorder(index, 1)}>Sağa</button>
              <button type="button" className="astral-pill" disabled={raf.moduller.length === 2 || (kind === "saklama" && storageCount === 1)}
                aria-label={`${label}: kaldır`}
                onClick={() => change({ moduller: raf.moduller.filter((_, i) => i !== index) }, true)}>Kaldır</button>
            </div>
          </li>;
        })}
      </ol>
      <button type="button" className="astral-pill" disabled={raf.moduller.length === 3}
        onClick={() => change({ moduller: [...raf.moduller, "acik"] }, true)}>Açık göz ekle</button>
    </fieldset>

    <RackDiagram rack={raf} travel={travels} />

    <fieldset>
      <legend>Çekilir kutu önizlemesi</legend>
      <p>Kutuları ayrı ayrı çek. Bu geçici hareket, indirilen dosyaya yazılmaz.</p>
      <div className="aura-stage-controls">
        {raf.moduller.map((kind, i) => {
          if (kind !== "saklama") return null;
          const label = `${i + 1}. bölme kutusu (cm)`;
          return <label className="aura-stage-field" key={i}>{label}
            <input aria-label={label} type="range" min={0} max={WALL_RACK_BIN_TRAVEL_CM} value={travels[i]}
              onChange={event => {
                const cm = event.currentTarget.valueAsNumber;
                setTravel(old => rackBinTravel(raf, old).map((prior, index) => index === i ? cm : prior));
              }} />
            <output>{travels[i]} / {WALL_RACK_BIN_TRAVEL_CM} cm</output>
          </label>;
        })}
      </div>
      <button className="astral-pill" type="button" disabled={!travels.some(Boolean)}
        onClick={() => setTravel([])}>Kutuları önizlemede kapat</button>
    </fieldset>

    <label className="aura-stage-field">Yerel raf planını aç
      <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void load(file);
      }} />
    </label>
    {error && <p role="alert">{error}</p>}
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={report.busy || !history.back.length} onClick={() => step(false)}>Rafı geri al</button>
      <button className="astral-pill" type="button" disabled={report.busy || !history.forward.length} onClick={() => step(true)}>Rafı yinele</button>
      <button className="astral-pill" type="button" disabled={report.busy || !!error} onClick={() => void review()}>Raf planını incele</button>
      <button className="astral-pill" type="button" disabled={!report.receipt} onClick={download}>İncelenen raf planını indir</button>
    </div>
    <p role="status">{report.message}</p>
    {report.receipt && <>
      <dl className="aura-stage-receipt">
        <dt>Öykü izi (SHA-256)</dt><dd><code data-rack="story">{report.receipt.storyHash}</code></dd>
        <dt>Raf planı izi (SHA-256)</dt><dd><code data-rack="plan">{report.receipt.planHash}</code></dd>
      </dl>
      <p>Yerel öykü üreticisine <code>--duvar-rafi-plani</code> ile dosyayı,
        <code> --duvar-rafi-onayi</code> ile yalnız onayladığın izi ver. Bu panel Blender veya Godot’u açmaz.</p>
    </>}
  </div>;
}

function RackDiagram({ rack, travel }: { rack: WallRack; travel: readonly number[] }) {
  const d = rackDimensions(rack);
  const size = d.moduleWidth;
  const moduleInset = WALL_RACK_MODULE_GAP_CM / 2;
  const binInset = moduleInset + WALL_RACK_BIN_INSET_CM / 2;
  const color = WALL_RACK_FINISH[rack.renk].preview;
  return <div className="story-rack-plans">
    <figure>
      <svg viewBox="-270 -256 254 276" role="img" aria-label="Duvar rafının önden ölçü şeması">
        <rect x="-267" y="-254" width="247" height="269" rx="8" className="story-rack-paper" />
        <path d="M-254 0H-34" className="story-rack-axis" />
        <text x="-244" y="-7">Zemin</text>
        <rect data-rack="envelope" x={d.left} y={-d.top} width={rack.genislik_cm} height={WALL_RACK_HEIGHT_CM}
          fill={color} className="story-rack-outline" />
        {rack.moduller.map((kind, i) => {
          const x = d.firstModule + i * size;
          return <g key={i} data-rack-module={kind}>
            <rect x={x + moduleInset} y={-d.top + 6} width={size - 2 * moduleInset} height={WALL_RACK_HEIGHT_CM - 12} fill={WALL_RACK_MODS[kind].color}
              className="story-rack-cell" />
            <rect x={x + 7} y={-d.top + 12} width={size - 14} height={42} rx="2" className="story-rack-inset" />
            {kind === "saklama" && <path d={`M${x + size / 2 - 7} ${-d.top + 33}h14`} className="story-rack-detail" />}
            {kind === "dosya" && [1, 2, 3].map(spine =>
              <path key={spine} d={`M${x + size * (.19 + spine * .15)} ${-d.top + 46}l3 -29`} className="story-rack-detail" />)}
            <text x={x + size / 2} y={-d.bottom - 12} textAnchor="middle" className="story-rack-cell-text">{WALL_RACK_MODS[kind].short}</text>
          </g>;
        })}
        <path d={`M${d.left} ${-d.bottom + 5}v17m0 -4H${d.right}m0 -13v17`} className="story-rack-axis" />
        <text x={(d.left + d.right) / 2} y={-d.bottom + 28} textAnchor="middle">{rack.genislik_cm} cm</text>
      </svg>
      <figcaption>Önden: yerden yükseklik ve soldan sağa sıralama.</figcaption>
    </figure>

    <figure>
      <svg viewBox="-270 -251 254 118" role="img" aria-label="Duvar rafının üstten kutu hareketi şeması">
        <rect x="-267" y="-248" width="247" height="111" rx="8" className="story-rack-paper" />
        <path d={`M-252 ${-d.wall}H-36`} className="story-rack-axis" />
        <text x="-242" y={-d.wall - 5}>Arka duvar</text>
        <rect x={d.left} y={-d.wall} width={rack.genislik_cm} height={d.wall - d.front}
          fill={color} className="story-rack-outline" />
        {rack.moduller.map((kind, i) => {
          const amount = travel[i];
          return <g key={i}>
            <rect x={d.firstModule + size * i + moduleInset} y={-d.wall + 3} width={size - 2 * moduleInset} height={d.wall - d.front - 6}
              fill={WALL_RACK_MODS[kind].color} className="story-rack-cell" />
            {kind === "saklama" && <>
              <rect data-rack-bin={i + 1} data-travel={amount} x={d.firstModule + size * i + binInset} y={-d.front - 16 + amount}
                width={size - 2 * binInset} height="16" rx="3" className="story-rack-bin" />
              <text x={d.firstModule + size * (i + .5)} y={-d.front + 31} textAnchor="middle">{amount} cm</text>
            </>}
          </g>;
        })}
      </svg>
      <figcaption>Üstten: kutu arka duvardan uzağa çekilir. Şema fizik veya çarpışma deneyi değildir.</figcaption>
    </figure>
  </div>;
}
