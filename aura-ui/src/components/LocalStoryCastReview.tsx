import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import {
  STORY_ACTOR_DIMENSIONS, LEGACY_STORY_CAST_SIZE, parseStoryCastCount, STORY_CAST_TEXT_LIMITS, STORY_BRIEF_LIMIT,
  STORY_LAYOUTS, STORY_PALETTES, STORY_PROPS, castChanges, castRoomCounts, inspectStoryCast, makeCastReceipt,
  makeBriefReceipt, makeStoryBrief, readStoryCast, reviseCastActor, reviseCastRoom, type BriefReceipt, type CastActor, type CastReceipt, type CastRoom,
  type StoryCast,
} from "../spatial/storyCastDraft";
import { STORY_CAST_BATCH, STORY_LIMIT } from "../spatial/storyCostumeDraft";
import "./localStoryCastReview.css";

const LocalStoryProjectReview = lazy(() => import("./LocalStoryProjectReview"));
const LocalStoryRoleReview = lazy(() => import("./LocalStoryRoleReview"));
const panelTitle = "Öykü ve karakter kadrosu";
const measures = Object.entries(STORY_ACTOR_DIMENSIONS) as [keyof typeof STORY_ACTOR_DIMENSIONS, typeof STORY_ACTOR_DIMENSIONS[keyof typeof STORY_ACTOR_DIMENSIONS]][];
const length = STORY_CAST_TEXT_LIMITS;
const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const describe = (error: unknown) => error instanceof Error ? error.message : "Yerel öykü taslağı okunamadı.";

type Draft = Readonly<{ current: StoryCast; original: StoryCast }>;

export default function LocalStoryCastReview({ blocked = false }: { blocked?: boolean }) {
  const available = useContext(DrawerImageVisibility) && !blocked;
  const [open, setOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  useEffect(() => { if (!available || !open) setProjectOpen(false); }, [available, open]);
  useEffect(() => { if (!available) setOpen(false); }, [available]);
  return <section className="astral-card story-cast-card" aria-label={panelTitle}>
    <h3>{panelTitle}</h3>
    <p>Türkçe kurgu başlangıcını hazırla. Yerel modelin önerdiği kadroyu ve mekânları Blender’dan önce düzenle.</p>
    <button className="astral-pill" type="button" disabled={!available} aria-expanded={available && open}
      onClick={() => setOpen(value => !value)}>{open ? "Öykü taslağını kapat" : "Öykü taslağını aç"}</button>
    {available && open && <>
      <CastStudio />
      <details onToggle={event => setProjectOpen(event.currentTarget.open)}>
        <summary>Çok paketli proje kadrosunu incele</summary>
        {projectOpen && <Suspense fallback={<p role="status">Yerel inceleme açılıyor…</p>}>
          <LocalStoryProjectReview />
        </Suspense>}
      </details>
    </>}
  </section>;
}

function saveLocal(name: string, data: Uint8Array<ArrayBuffer>, mime: string, previous: { current: string }) {
  if (previous.current) URL.revokeObjectURL(previous.current);
  const object = URL.createObjectURL(new Blob([data], { type: mime }));
  previous.current = object;
  const a = document.createElement("a");
  a.href = object;
  a.download = name;
  a.click();
}

function CastStudio() {
  const [brief, setBrief] = useState("");
  const [suggestRoles, setSuggestRoles] = useState(false);
  const [countText, setCountText] = useState(String(LEGACY_STORY_CAST_SIZE));
  const [briefReceipt, setBriefReceipt] = useState<BriefReceipt | null>(null);
  const [briefNote, setBriefNote] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [actorId, setActorId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [receipt, setReceipt] = useState<CastReceipt | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const briefRequest = useRef(0);
  const briefUrl = useRef("");
  const planUrl = useRef("");
  const current = draft?.current;
  const selectedActor = current?.characters.find(row => row.id === actorId);
  const selectedRoom = current?.locations.find(row => row.id === roomId);

  let seed: ReturnType<typeof makeStoryBrief> | null = null;
  let seedError = "";
  try { seed = makeStoryBrief(brief); } catch (reason) { if (brief) seedError = describe(reason); }
  let selectedCount: number | null = null;
  let countError = "";
  if (!suggestRoles) {
    try { selectedCount = parseStoryCastCount(countText); } catch (reason) { countError = describe(reason); }
  }
  const mismatchedCast = Boolean(!suggestRoles && briefReceipt && draft && draft.original.characters.length !== briefReceipt.count);
  let validation = "";
  if (current) {
    try { inspectStoryCast(current); } catch (reason) { validation = describe(reason); }
  }

  function discardURL() {
    if (planUrl.current) URL.revokeObjectURL(planUrl.current);
    planUrl.current = "";
  }
  useEffect(() => () => {
    request.current++;
    briefRequest.current++;
    discardURL();
    if (briefUrl.current) URL.revokeObjectURL(briefUrl.current);
  }, []);

  function invalidate(note = "") {
    discardURL();
    setReceipt(null);
    setStatus(note);
    setBusy(false);
    return ++request.current;
  }
  function edit(next: StoryCast) {
    invalidate();
    setDraft(old => old && { ...old, current: next });
  }
  function retireBrief() {
    if (briefUrl.current) URL.revokeObjectURL(briefUrl.current);
    briefUrl.current = "";
    briefRequest.current++;
    setBriefReceipt(null);
    setBriefNote("");
    invalidate();
  }
  async function reviewBrief() {
    if (!suggestRoles && selectedCount === null) return;
    const ticket = ++briefRequest.current;
    setBriefNote("Başlangıç metninin izi hesaplanıyor…");
    try {
      const prepared = await makeBriefReceipt(brief, selectedCount ?? LEGACY_STORY_CAST_SIZE);
      if (ticket !== briefRequest.current) return;
      setBriefReceipt(prepared);
      setBriefNote("Metin hazır. Yerel model kendiliğinden açılmaz.");
    } catch (reason) {
      if (ticket === briefRequest.current) setBriefNote(describe(reason));
    }
  }
  async function pick(file: File) {
    const ticket = invalidate("Öykü taslağı yerelde okunuyor…");
    setBusy(true);
    try {
      if (!file.size || file.size > STORY_LIMIT) throw Error("Öykü taslağı boş veya 32 KiB sınırını aşıyor.");
      const next = readStoryCast(await file.arrayBuffer());
      if (ticket !== request.current) return;
      setDraft({ current: next, original: next });
      setActorId(next.characters[0].id);
      setRoomId(next.locations[0].id);
      setStatus(`${next.characters.length} karakter ve bağlı mekânlar açıldı. Kurgu doğruluğunu sen incele.`);
    } catch (reason) {
      if (ticket === request.current) setStatus(describe(reason));
    } finally { if (ticket === request.current) setBusy(false); }
  }
  async function review() {
    if (!current || mismatchedCast) return;
    const ticket = invalidate("Düzenlenen planın izi hesaplanıyor…");
    setBusy(true);
    try {
      const next = await makeCastReceipt(current);
      if (ticket !== request.current) return;
      setReceipt(next);
      setStatus(`${current.characters.length} karakterli plan incelemeye hazır. Blender başlatılmadı.`);
    } catch (reason) {
      if (ticket === request.current) setStatus(describe(reason));
    } finally { if (ticket === request.current) setBusy(false); }
  }

  return <div className="story-cast-studio">
    <p>Dosyalar ve düzenlemeler bu panelde kalır. İndirmediğin değişiklikler paneli kapattığında silinir.</p>
    <fieldset>
      <legend>1. Kurgu başlangıcını yaz</legend>
      <label className="aura-stage-field">Türkçe kurgu başlangıcı
        <textarea rows={5} value={brief} maxLength={8192}
          placeholder="Kısa bir konu, korunacak isimler ve önemli mekânları yaz."
          onChange={event => {
            retireBrief();
            setBrief(event.currentTarget.value);
          }} />
      </label>
      <label>
        <input type="checkbox" checked={suggestRoles} onChange={event => {
          retireBrief();
          setSuggestRoles(event.currentTarget.checked);
        }} /> Önce öyküye göre rolleri incele
      </label>
      {!suggestRoles && <>
      <label className="aura-stage-field">Bu paketteki karakter sayısı
        <input type="text" inputMode="numeric" maxLength={3} value={countText}
          aria-invalid={Boolean(countError)} aria-describedby="aura-cast-batch-note"
          onChange={event => { retireBrief(); setCountText(event.currentTarget.value); }} />
      </label>
      <p id="aura-cast-batch-note">Yerel üretim bu pakette 1–{STORY_CAST_BATCH} karakter işler. Bu, bütün oyunun kadro sınırı değil.</p>
      {countError && <p role="alert">{countError}</p>}
      </>}
      <p className="story-cast-hint">Gerçek kişi bilgisi yerine özgün kurgu kullan. Bu alan kendi başına model çağırmaz.</p>
      <p>{seed ? Array.from(seed.text).length : 0} / {length.premise} karakter · {seed ? seed.bytes.byteLength : 0} / {STORY_BRIEF_LIMIT} bayt</p>
      {seedError && <p role="alert">{seedError}</p>}
      <div className="aura-stage-actions">
        <button className="astral-pill" type="button" disabled={!seed || (!suggestRoles && selectedCount === null)} onClick={() => void reviewBrief()}>Başlangıç metninin izini hesapla</button>
        <button className="astral-pill" type="button" disabled={!briefReceipt}
          onClick={() => briefReceipt && saveLocal("oyku-baslangici.txt", briefReceipt.bytes, "text/plain;charset=utf-8", briefUrl)}>Kurgu başlangıcını indir</button>
      </div>
      <p role="status">{briefNote}</p>
      {briefReceipt && <>
        <dl className="aura-stage-receipt"><dt>Kurgu başlangıcının izi (SHA-256)</dt>
          <dd><code data-cast="brief">{briefReceipt.sourceHash}</code></dd></dl>
        {suggestRoles ? <Suspense fallback={<p role="status">Yerel rol incelemesi açılıyor…</p>}>
          <LocalStoryRoleReview key={briefReceipt.sourceHash} sourceHash={briefReceipt.sourceHash} sourceText={briefReceipt.text} />
        </Suspense> : <p>Yerel öykü yardımcısına <code>--oyku</code> ile bu dosyayı,
          <code data-cast="count-flag"> {briefReceipt.count === LEGACY_STORY_CAST_SIZE ? "--on-karakter" : `--karakter-sayisi ${briefReceipt.count}`}</code>
          {", "}<code>--kaynak-onayi</code> ile bu izi ver. Yerel modeli sen seçersin.</p>}
      </>}
    </fieldset>
    <fieldset>
      <legend>2. Yerel model taslağını aç</legend>
      <label className="aura-stage-field">Karakter kadrosu JSON taslağı
        <input type="file" accept=".json,application/json" onChange={event => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) void pick(selected);
        }} />
      </label>
      <p>Başka bir yerel öykü paketini de açabilirsin. Öykü burada çalıştırılmaz.</p>
      {mismatchedCast && <p role="alert">İstenen {briefReceipt!.count} karakterle dosyadaki {draft!.original.characters.length} karakter eşleşmiyor. Doğru paketi aç veya yerel talebi yeniden incele.</p>}
      {briefReceipt && draft && <p data-cast="source-match">{draft.original.premise === briefReceipt.text
        ? "Dosyadaki ilk konu, bu panelde hazırladığın metinle aynı."
        : "Dosyadaki ilk konu, bu panelde hazırladığın metinden farklı. Karakterleri kabul etmeden önce kaynağı kontrol et."}</p>}
    </fieldset>
    {draft && current && selectedActor && selectedRoom && <>
      <fieldset disabled={busy}>
        <legend>Öykünün adı ve konusu</legend>
        <Line label="Öykü adı" value={current.title} max={length.title} onChange={title => edit({ ...current, title })} />
        <Line label="Öykünün konusu" value={current.premise} max={length.premise} rows={3}
          onChange={premise => edit({ ...current, premise })} />
        <button className="astral-pill" type="button" disabled={current.title === draft.original.title && current.premise === draft.original.premise}
          onClick={() => edit({ ...current, title: draft.original.title, premise: draft.original.premise })}>İlk konuya dön</button>
      </fieldset>
      <CastMap current={current} original={draft.original} activeRoom={roomId} activeActor={actorId}
        onRoom={setRoomId} onActor={setActorId} />
      <RoomEditor current={selectedRoom} original={draft.original.locations.find(room => room.id === selectedRoom.id)!}
        rooms={current.locations} busy={busy} onSelect={setRoomId} onEdit={patch => edit(reviseCastRoom(current, roomId, patch))} />
      <ActorEditor current={selectedActor} original={draft.original.characters.find(actor => actor.id === selectedActor.id)!}
        actors={current.characters} rooms={current.locations} busy={busy} onSelect={setActorId}
        onEdit={patch => edit(reviseCastActor(current, actorId, patch))} />
      {validation && <p role="alert">{validation}</p>}
      <div className="aura-stage-actions">
        <button className="astral-pill" type="button" disabled={busy || current === draft.original}
          onClick={() => edit(draft.original)}>Tüm taslağı ilk hâline döndür</button>
        <button className="astral-pill" type="button" disabled={busy || !!validation || mismatchedCast} onClick={() => void review()}>Düzenlenen öyküyü incele</button>
        <button className="astral-pill" type="button" disabled={!receipt}
          onClick={() => receipt && saveLocal("oyku-karakter-kadrosu.json", receipt.bytes, "application/json", planUrl)}>İncelenen öyküyü indir</button>
      </div>
      {receipt && <div>
        <dl className="aura-stage-receipt"><dt>Karakter kadrosu plan izi (SHA-256)</dt>
          <dd><code data-cast="sha">{receipt.projectHash}</code></dd></dl>
        <p>Bu indirilen dosyayı öykü üreticisinde <code>--plan</code> ile, yalnız kabul ettiğin bu izi
          <code> --onay</code> ile ver. İndirmek üretim onayı sayılmaz.</p>
      </div>}
    </>}
    <p role="status">{status}</p>
  </div>;
}

function Line({ label, value, max, rows, onChange }: { label: string; value: string; max: number; rows?: number; onChange: (value: string) => void }) {
  return <label className="aura-stage-field">{label}
    {rows
      ? <textarea rows={rows} value={value} maxLength={max * 2} onChange={event => onChange(event.currentTarget.value)} />
      : <input type="text" value={value} maxLength={max * 2} onChange={event => onChange(event.currentTarget.value)} />}
  </label>;
}

function CastMap({ current, original, activeRoom, activeActor, onRoom, onActor }: {
  current: StoryCast; original: StoryCast; activeRoom: string; activeActor: string;
  onRoom: (id: string) => void; onActor: (id: string) => void;
}) {
  const counts = castRoomCounts(current);
  const changes = castChanges(current, original);
  return <section aria-label="Öykünün mekân ve karakter dağılımı" className="story-cast-map">
    <h4>Mekân ve karakter dağılımı</h4>
    <p data-cast="counts">{current.characters.length} karakter · {current.locations.length} mekân</p>
    <p data-cast="changes">{changes.story ? "Öykü değişti" : "Öykü aynı"} · {changes.rooms.length} mekân ve {changes.actors.length} karakter düzenlendi.</p>
    <div className="story-cast-room-grid">{current.locations.map(room => {
      const count = counts.get(room.id) ?? 0;
      return <article className="story-cast-room" key={room.id} data-cast-room={room.id}>
        <h5><button type="button" className="astral-pill" aria-pressed={room.id === activeRoom}
          onClick={() => onRoom(room.id)}>{room.label || "Adsız mekân"}</button></h5>
        <p data-cast-room-count={count}>{STORY_LAYOUTS[room.kind]} · {count} karakter{changes.rooms.includes(room.id) ? " · Düzenlendi" : ""}</p>
        <ul>{current.characters.filter(actor => actor.location === room.id).map(actor => <li key={actor.id}>
          <button type="button" className="astral-pill" aria-pressed={actor.id === activeActor}
            onClick={() => onActor(actor.id)}>{actor.name || "Adsız karakter"}{changes.actors.includes(actor.id) ? " · Düzenlendi" : ""}</button>
          <span>{actor.role}</span>
        </li>)}</ul>
      </article>;
    })}</div>
  </section>;
}

function RoomEditor({ current, original, rooms, busy, onSelect, onEdit }: {
  current: CastRoom; original: CastRoom; rooms: readonly CastRoom[]; busy: boolean;
  onSelect: (id: string) => void; onEdit: (patch: Partial<Omit<CastRoom, "id">>) => void;
}) {
  return <fieldset disabled={busy}>
    <legend>Mekânı düzenle</legend>
    <label className="aura-stage-field">Düzenlenen mekân
      <select value={current.id} onChange={event => onSelect(event.currentTarget.value)}>
        {rooms.map(room => <option key={room.id} value={room.id}>{room.label || "Adsız mekân"}</option>)}
      </select>
    </label>
    <div className="aura-stage-controls">
      <Line label="Mekân adı" value={current.label} max={length.label} onChange={label => onEdit({ label })} />
      <label className="aura-stage-field">Mekânın türü
        <select value={current.kind} onChange={event => onEdit({ kind: event.currentTarget.value as CastRoom["kind"] })}>
          {Object.entries(STORY_LAYOUTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
    <Line label="Mekândaki olay" value={current.hook} max={length.hook} rows={3} onChange={hook => onEdit({ hook })} />
    <details><summary>İlk mekân taslağı</summary><p>{original.label}: {original.hook}</p></details>
    <button className="astral-pill" type="button" disabled={current.label === original.label && current.kind === original.kind && current.hook === original.hook}
      onClick={() => onEdit(original)}>İlk mekân taslağına dön</button>
  </fieldset>;
}

function ActorEditor({ current, original, actors, rooms, busy, onSelect, onEdit }: {
  current: CastActor; original: CastActor; actors: readonly CastActor[]; rooms: readonly CastRoom[]; busy: boolean;
  onSelect: (id: string) => void; onEdit: (patch: Partial<Omit<CastActor, "id">>) => void;
}) {
  return <fieldset disabled={busy}>
    <legend>Karakteri düzenle</legend>
    <label className="aura-stage-field">Düzenlenen karakter
      <select value={current.id} onChange={event => onSelect(event.currentTarget.value)}>
        {actors.map(actor => <option key={actor.id} value={actor.id}>{actor.name || "Adsız karakter"}</option>)}
      </select>
    </label>
    <div className="aura-stage-controls">
      <Line label="Karakter adı" value={current.name} max={length.name} onChange={name => onEdit({ name })} />
      <Line label="Karakterin rolü" value={current.role} max={length.role} onChange={role => onEdit({ role })} />
      <label className="aura-stage-field">Karakterin bağlı mekânı
        <select value={current.location} onChange={event => onEdit({ location: event.currentTarget.value })}>
          {rooms.map(room => <option key={room.id} value={room.id}>{room.label || "Adsız mekân"}</option>)}
        </select>
      </label>
      <label className="aura-stage-field">Karakterin rengi
        <select value={current.palette} onChange={event => onEdit({ palette: event.currentTarget.value as CastActor["palette"] })}>
          {Object.entries(STORY_PALETTES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className="aura-stage-field">Karakterin eşyası
        <select value={current.prop} onChange={event => onEdit({ prop: event.currentTarget.value as CastActor["prop"] })}>
          {Object.entries(STORY_PROPS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
    <Line label="Karakterin amacı" value={current.goal} max={length.goal} rows={2} onChange={goal => onEdit({ goal })} />
    <div className="aura-stage-controls">{measures.map(([id, rule]) => {
      const label = `${rule.label} (cm)`;
      return <label className="aura-stage-field" key={id}>{label}
        <input type="range" min={rule.min} max={rule.max} step=".01" aria-label={label} value={current[id] * 100}
          onChange={event => onEdit({ [id]: event.currentTarget.valueAsNumber / 100 })} />
        <output>{num.format(current[id] * 100)} cm</output>
      </label>;
    })}</div>
    <details><summary>İlk karakter taslağı</summary><p>{original.name}: {original.role}. {original.goal}</p></details>
    <button className="astral-pill" type="button" disabled={Object.keys(original).every(key => original[key as keyof CastActor] === current[key as keyof CastActor])}
      onClick={() => onEdit(original)}>İlk karakter taslağına dön</button>
  </fieldset>;
}
