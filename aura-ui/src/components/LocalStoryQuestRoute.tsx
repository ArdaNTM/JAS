import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { STORY_LIMIT } from "../spatial/storyCostumeDraft";
import {
  amendQuestSteps, blankQuestDialogue, changeQuestRoom, chooseQuestGateMode, chooseQuestPlayer, CLOSED_QUEST_PREVIEW, eligibleQuestRooms, emptyQuestStep, findQuestPlayer,
  inspectQuestRoute, makeQuestReceipt, moveQuestStep, questDialoguePreview, questGuideChoices, questPlayerChoices,
  QUEST_DIALOGUE_TEXT, QUEST_LIMIT, QUEST_TEXT, readQuestRoute, readQuestStory,
  seedQuest, updateQuestGate, updateQuestStep, type QuestDialogue, type QuestPreview, type QuestPreviewEvent, type QuestReceipt, type QuestRoute, type QuestRoom, type QuestStep, type QuestStory,
} from "../spatial/storyQuestRoute";
import QuestGateEditor from "./QuestGateEditor";
import QuestPlayerEvidence from "./QuestPlayerEvidence";
import "./localStoryQuestRoute.css";

type Source = Readonly<{ story: QuestStory; bytes: ArrayBuffer; serial: number }>;
type History = Readonly<{ draft: QuestRoute; undo: readonly QuestRoute[]; redo: readonly QuestRoute[] }>;
const start = (story: QuestStory): History => ({ draft: seedQuest(story), undo: [], redo: [] });
const issue = (error: unknown) => error instanceof Error ? error.message : "Yerel görev rotası okunamadı.";

export default function LocalStoryQuestRoute({ blocked = false }: { blocked?: boolean }) {
  const available = useContext(DrawerImageVisibility) && !blocked;
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!available) setOpen(false); }, [available]);
  return <section className="astral-card story-quest-card" aria-label="Öykü görev rotası">
    <h3>Öykü görev rotası</h3>
    <p>Onaylı üç boyutlu öykü için oynanacak iki veya üç durak tasarla.</p>
    <button className="astral-pill" type="button" disabled={!available} aria-expanded={available && open}
      onClick={() => setOpen(value => !value)}>{open ? "Görev rotasını kapat" : "Görev rotasını aç"}</button>
    {available && open && <QuestSource />}
  </section>;
}

function QuestSource() {
  const [source, setSource] = useState<Source | null>(null);
  const [state, setState] = useState("");
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);
  async function pick(file: File) {
    const ticket = ++request.current;
    setState("Öykü dosyası okunuyor…");
    // Selecting a new source always retires old review permissions, even
    // if the replacement eventually proves unreadable.
    setSource(null);
    try {
      if (!file.size || file.size > STORY_LIMIT) throw Error("Öykü dosyası boş veya 32 KiB sınırını aşıyor.");
      const bytes = await file.arrayBuffer();
      const story = readQuestStory(bytes);
      if (ticket !== request.current) return;
      if (story.rooms.length < 2) throw Error("Görev rotası için öyküde en az iki geçerli mekân olmalı.");
      setSource({ story, bytes, serial: ticket });
      setState("Öykü yerelde açıldı.");
    } catch (reason) { if (ticket === request.current) setState(issue(reason)); }
  }
  return <div className="story-quest-studio">
    <p>Buradaki taslaklar bu panelde kalır. İndirmediğin değişiklikler panel kapanınca silinir.</p>
    <Pick label="Rota için öykü dosyası seç" onFile={file => void pick(file)} />
    <p role="status">{state}</p>
    {source && <QuestEditor key={source.serial} source={source} />}
  </div>;
}

function Pick({ label, onFile }: { label: string; onFile: (value: File) => void }) {
  return <label className="aura-stage-field">{label}
    <input type="file" accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) onFile(file);
    }} />
  </label>;
}

function QuestEditor({ source }: { source: Source }) {
  const [history, setHistory] = useState(() => start(source.story));
  const [receipt, setReceipt] = useState<QuestReceipt | null>(null);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<QuestPreview>(CLOSED_QUEST_PREVIEW);
  const sequence = useRef(0);
  const downloadUrl = useRef("");
  const inputs = useRef(new Map<string, HTMLSelectElement>());
  const pendingFocus = useRef("");
  const { draft } = history;
  useLayoutEffect(() => {
    const desired = pendingFocus.current;
    pendingFocus.current = "";
    if (desired) inputs.current.get(desired)?.focus();
  }, [draft.adimlar]);
  function revoke() {
    if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    downloadUrl.current = "";
  }
  useEffect(() => () => { sequence.current++; revoke(); }, []);

  let error = "";
  try { inspectQuestRoute(draft, source.story); } catch (reason) { error = issue(reason); }

  function retire(note = "", closePreview = true) {
    revoke();
    setReceipt(null);
    if (closePreview) setPreview(CLOSED_QUEST_PREVIEW);
    setPending(false);
    setNote(note);
    return ++sequence.current;
  }
  function commit(value: QuestRoute, note = "") {
    if (value === draft) return;
    retire(note);
    setHistory({ draft: value, undo: [...history.undo.slice(-19), draft], redo: [] });
  }
  function changeStep(slot: number, patch: Partial<QuestStep>, note = "") {
    commit(updateQuestStep(draft, slot, patch), note);
  }
  function move(slot: number, dir: -1 | 1) {
    const next = moveQuestStep(draft, slot, dir);
    if (next === draft) return;
    const moved = draft.adimlar[slot];
    pendingFocus.current = moved.mekan;
    const room = source.story.rooms.find(row => row.id === moved.mekan);
    commit(next, `${room?.name ?? "Mekân"} ${slot + dir + 1}. durağa taşındı.${next.surum === 4 ? " Değişen geçit uçlarını yeniden düzenle." : ""}`);
  }
  function step(redo: boolean) {
    const pick = (redo ? history.redo : history.undo).at(-1);
    if (!pick) return;
    retire(redo ? "Rota düzenlemesi yinelendi." : "Rota düzenlemesi geri alındı.");
    setHistory(redo
      ? { draft: pick, undo: [...history.undo, draft], redo: history.redo.slice(0, -1) }
      : { draft: pick, undo: history.undo.slice(0, -1), redo: [...history.redo, draft] });
  }
  async function load(file: File) {
    const ticket = retire("Rota dosyası yerelde okunuyor…");
    setPending(true);
    try {
      if (!file.size || file.size > QUEST_LIMIT) throw Error("Rota dosyası boş veya 8 KiB sınırını aşıyor.");
      const next = readQuestRoute(await file.arrayBuffer(), source.story);
      if (ticket !== sequence.current) return;
      commit(next, "Yerel rota açıldı. Önizleme başlangıç konumunda.");
    } catch (reason) {
      if (ticket === sequence.current) setNote(issue(reason));
    } finally { if (ticket === sequence.current) setPending(false); }
  }
  async function review() {
    const ticket = retire("Rota izi hesaplanıyor…", false);
    setPending(true);
    try {
      const next = await makeQuestReceipt(draft, source.bytes);
      if (ticket !== sequence.current) return;
      setReceipt(next);
      setNote("Rota izleri hazır. 3B üretim için ayrıca onay gerekir.");
    } catch (reason) {
      if (ticket === sequence.current) setNote(issue(reason));
    } finally { if (ticket === sequence.current) setPending(false); }
  }
  function save() {
    if (!receipt) return;
    revoke();
    downloadUrl.current = URL.createObjectURL(new Blob([receipt.bytes], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = downloadUrl.current;
    anchor.download = "oyku-gorev-rotasi.json";
    anchor.click();
  }
  const free = eligibleQuestRooms(draft, source.story);
  return <>
    <h4>{source.story.title}</h4>
    <QuestPlayerCard route={draft} story={source.story} disabled={pending}
      onSelect={id => {
        try {
          const next = chooseQuestPlayer(draft, source.story, id);
          const actor = findQuestPlayer(source.story.rooms, id);
          commit(next, actor ? `${actor.name} oynanabilir karakter olarak seçildi.` : "Rota ışık işaretine döndü.");
        } catch (reason) { setNote(issue(reason)); }
      }} />
    {draft.surum !== 1 && <QuestPlayerEvidence key={`${draft.surum}:${draft.oyuncu}:${draft.surum >= 3 ? receipt?.routeHash ?? "" : ""}`}
      actor={draft.oyuncu} source={source.bytes} routeReceipt={draft.surum >= 3 ? receipt ?? undefined : undefined} />}
    <fieldset disabled={pending}>
      <legend>Ad ve durak sırası</legend>
      <TextField name="Görev rotasının adı" value={draft.ad} max={QUEST_TEXT.ad}
        onEdit={ad => commit({ ...draft, ad })} />
      <p>Duraklar sıra ile açılır. Bir durağın ipucu alınmadan sonraki durak tamamlanmaz.</p>
      <ol className="story-quest-stops">
        {draft.adimlar.map((item, index) => {
          const label = `${index + 1}. durak`;
          const room = source.story.rooms.find(row => row.id === item.mekan)!;
          return <li key={item.mekan} data-quest-room={item.mekan}>
            <strong>{label}: {room.name}</strong>
            <div className="aura-stage-controls">
              <label className="aura-stage-field">{label} mekânı
                <select value={item.mekan} ref={node => {
                  if (node) inputs.current.set(item.mekan, node); else inputs.current.delete(item.mekan);
                }} onChange={event => {
                  const value = eligibleQuestRooms(draft, source.story, index).find(row => row.id === event.currentTarget.value);
                  if (!value) return;
                  // The row key changes with room. Preserve keyboard focus,
                  // but never carry an actor into a different room.
                  const next = changeQuestRoom(item, value);
                  pendingFocus.current = value.id;
                  changeStep(index, next, item.karakter && !next.karakter ? "Önceki karakter bu mekâna ait olmadığı için çıkarıldı." : "");
                }}>
                  {eligibleQuestRooms(draft, source.story, index).map(which => <option key={which.id} value={which.id}>{which.name}</option>)}
                </select>
              </label>
              <label className="aura-stage-field">{label} karakteri
                <select value={item.karakter ?? ""} onChange={event => changeStep(index, { karakter: event.currentTarget.value || null },
                  item.sohbet ? "Rehber değiştiği için önceki konuşma kaldırıldı. Bu düzenlemeyi geri alabilirsin." : "")}>
                  <option value="">Karakter gerekmez</option>
                  {questGuideChoices(draft, room).map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
                </select>
              </label>
            </div>
            <TextField name={`${label} hedefi`} value={item.hedef} max={QUEST_TEXT.hedef} multiline
              onEdit={hedef => changeStep(index, { hedef })} />
            <TextField name={`${label} ipucu`} value={item.ipucu} max={QUEST_TEXT.ipucu} multiline
              onEdit={ipucu => changeStep(index, { ipucu })} />
            {draft.surum !== 1 && item.karakter && <GuideDialogueEditor label={label}
              guide={room.actors.find(actor => actor.id === item.karakter)?.name ?? ""}
              value={item.sohbet ?? null} edit={sohbet => changeStep(index, { sohbet })} />}
            <div className="aura-stage-actions">
              <button className="astral-pill" type="button" disabled={!index} aria-label={`${label}: öne taşı`}
                onClick={() => move(index, -1)}>Öne taşı</button>
              <button className="astral-pill" type="button" disabled={index === draft.adimlar.length - 1} aria-label={`${label}: arkaya taşı`}
                onClick={() => move(index, 1)}>Arkaya taşı</button>
              <button className="astral-pill" type="button" disabled={draft.adimlar.length <= 2} aria-label={`${label}: çıkar`}
                onClick={() => commit(amendQuestSteps(draft, draft.adimlar.filter((_, i) => i !== index)))}>Durağı çıkar</button>
            </div>
          </li>;
        })}
      </ol>
      <button className="astral-pill" type="button" disabled={draft.adimlar.length >= 3 || !free.length}
        onClick={() => free.length && commit(amendQuestSteps(draft, [...draft.adimlar, emptyQuestStep(free[0].id)]))}>Durak ekle</button>
    </fieldset>

    <QuestGateEditor route={draft} story={source.story} disabled={pending}
      toggle={enabled => {
        try { commit(chooseQuestGateMode(draft, enabled)); }
        catch (reason) { setNote(issue(reason)); }
      }}
      edit={(i, side, change) => commit(updateQuestGate(draft, i, side, change))} />
    <QuestWalk route={draft} rooms={source.story.rooms} position={preview} disabled={!!error}
      onTurn={event => setPreview(prior => questDialoguePreview(prior, event, draft))} />
    <Pick label="Yerel görev rotasını aç" onFile={file => void load(file)} />
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={pending || !history.undo.length} onClick={() => step(false)}>Rotayı geri al</button>
      <button className="astral-pill" type="button" disabled={pending || !history.redo.length} onClick={() => step(true)}>Rotayı yinele</button>
      <button className="astral-pill" type="button" disabled={pending || !!error} onClick={() => void review()}>Görev rotasını incele</button>
      <button className="astral-pill" type="button" disabled={!receipt} onClick={save}>İncelenen rotayı indir</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <p role="status">{note}</p>
    {receipt && <>
      <dl className="aura-stage-receipt">
        <dt>Öykü izi (SHA-256)</dt><dd><code data-quest="story">{receipt.storyHash}</code></dd>
        <dt>Görev rotası izi (SHA-256)</dt><dd><code data-quest="plan">{receipt.routeHash}</code></dd>
      </dl>
      <p>Yerel öykü üreticisine <code>--gorev-rotasi-plani</code> ile bu dosyayı,
        <code> --gorev-rotasi-onayi</code> ile onayladığın izi ver. Bu panel Blender veya Godot’u başlatmaz.</p>
    </>}
  </>;
}

function QuestPlayerCard({ route, story, disabled, onSelect }: {
  route: QuestRoute; story: QuestStory; disabled: boolean; onSelect: (id: string | null) => void;
}) {
  const selected = route.surum !== 1 ? findQuestPlayer(story.rooms, route.oyuncu) : null;
  const players = questPlayerChoices(route, story);
  return <fieldset className="story-quest-player" disabled={disabled}>
    <legend>Rotada kimi yöneteceksin?</legend>
    <div className="story-quest-player-grid">
      <label className="aura-stage-field">Oynanabilir karakter
        <select value={selected?.id ?? ""} onChange={event => onSelect(event.currentTarget.value || null)}>
          <option value="" disabled={route.surum >= 3}>Işık işareti</option>
          {story.rooms.map(room => <optgroup key={room.id} label={room.name}>
            {players.filter(player => player.homeId === room.id).map(player => <option
              key={player.id} value={player.id} disabled={player.guide}>{player.name}{player.guide ? " (rehber)" : ""}</option>)}
          </optgroup>)}
        </select>
      </label>
      <dl className="story-quest-player-summary">
        <dt>Rotadaki oyuncu</dt><dd data-quest="player">{selected?.name ?? "Işık işareti"}</dd>
        {selected ? <><dt>Öyküdeki mekânı</dt><dd>{selected.homeName}</dd></>
          : <><dt>Plan biçimi</dt><dd>Sürüm 1</dd></>}
      </dl>
    </div>
    {selected
      ? <p>Godot projesi onaylı karakteri kullanır. Kendi mekânında aynı kişi iki kez görünmez.</p>
      : <p>Işık işareti eski rotalarla aynı şekilde çalışır. İstersen öyküdeki bir karakteri seç.</p>}
    <p>Bir durağa rehber seçilen kişi aynı rotanın oyuncusu olamaz.</p>
    {route.surum === 3 && <p>Işık işaretine dönmek için önce rehber konuşmalarını kaldır.</p>}
  </fieldset>;
}

function GuideDialogueEditor({ label, guide, value, edit }: {
  label: string; guide: string; value: QuestDialogue | null; edit: (next: QuestDialogue | null) => void;
}) {
  const add = useRef<HTMLButtonElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  const focusNext = useRef(false);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    if (value) fields.current?.querySelector<HTMLElement>("input,textarea")?.focus();
    else add.current?.focus();
  }, [value]);
  function toggle() {
    focusNext.current = true;
    edit(value ? null : blankQuestDialogue());
  }
  if (!value) return <button type="button" ref={add} className="astral-pill" onClick={toggle}
    aria-label={`${label}: rehber konuşması ekle`}>Rehber konuşması ekle</button>;
  return <fieldset ref={fields} className="story-quest-dialogue">
    <legend>{label}: {guide} ile konuşma</legend>
    <p>Oyuncu rehberin sorusunu yanıtlar. Doğru cevap, rehberin sözlerini ve rota ipucunu açar.</p>
    <TextField name={`${label} rehberin sorusu`} value={value.soru} max={QUEST_DIALOGUE_TEXT.soru}
      onEdit={soru => edit({ ...value, soru })} />
    {value.secenekler.map((option, i) => <TextField key={i} name={`${label} cevap ${i + 1}`}
      value={option} max={QUEST_DIALOGUE_TEXT.secenek} onEdit={next => edit({
        ...value, secenekler: i === 0 ? [next, value.secenekler[1]] : [value.secenekler[0], next],
      })} />)}
    <label className="aura-stage-field">{label} doğru cevap
      <select value={value.dogru} onChange={event => edit({ ...value, dogru: event.currentTarget.value === "1" ? 1 : 0 })}>
        <option value="0">Birinci cevap</option><option value="1">İkinci cevap</option>
      </select>
    </label>
    <TextField name={`${label} rehberin yanıtı`} value={value.yanit} max={QUEST_DIALOGUE_TEXT.yanit} multiline
      onEdit={yanit => edit({ ...value, yanit })} />
    <button type="button" className="astral-pill" onClick={toggle}
      aria-label={`${label}: rehber konuşmasını kaldır`}>Konuşmayı kaldır</button>
  </fieldset>;
}

function TextField({ name, value, max, multiline, onEdit }: {
  name: string; value: string; max: number; multiline?: boolean; onEdit: (next: string) => void;
}) {
  const count = Array.from(value.trim()).length;
  return <label className="aura-stage-field">{name}
    {multiline
      ? <textarea aria-label={name} rows={2} maxLength={max * 2} value={value}
        onChange={event => onEdit(event.currentTarget.value.replace(/[\r\n]+/gu, " "))} />
      : <input aria-label={name} maxLength={max * 2} value={value} onChange={event => onEdit(event.currentTarget.value)} />}
    <output aria-hidden="true">{count} / {max}</output>
  </label>;
}

function QuestWalk({ route, rooms, position, disabled, onTurn }: {
  route: QuestRoute; rooms: readonly QuestRoom[]; position: QuestPreview; disabled: boolean;
  onTurn: (event: QuestPreviewEvent) => void;
}) {
  type Turn = Parameters<typeof onTurn>[0];
  const requested = useRef(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const clueButton = useRef<HTMLButtonElement>(null);
  const answerButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const gateButton = useRef<HTMLButtonElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  function turn(event: Turn) {
    requested.current = true;
    onTurn(event);
  }
  useLayoutEffect(() => {
    if (!requested.current) return;
    requested.current = false;
    const target = position.phase === "off" ? openButton
      : position.phase === "inspect" ? (answerButton.current ? answerButton : clueButton)
      : position.phase === "retry" ? answerButton : position.phase === "clue" ? (gateButton.current ? gateButton : nextButton)
      : position.phase === "gate" ? nextButton : restartButton;
    target.current?.focus();
  }, [position]);
  const current = route.adimlar[position.index];
  const room = current && rooms.find(row => row.id === current.mekan);
  const player = route.surum !== 1 ? findQuestPlayer(rooms, route.oyuncu) : null;
  const dialogue = current?.sohbet;
  const gate = route.surum === 4 ? route.gecitler[position.index] : undefined;
  return <fieldset className="story-quest-walk">
    <legend>Durak sırası önizlemesi</legend>
    <p>Bu bir metin önizlemesi. Üç boyutlu hareket, onaylı Godot projesinde yapılır.</p>
    {position.phase === "off"
      ? <button className="astral-pill" type="button" ref={openButton} disabled={disabled} onClick={() => turn("open")}>Rotayı önizle</button>
      : <>
        <ol aria-label="Önizleme sırası" className="story-quest-timeline">
          {route.adimlar.map((step, i) => <li key={step.mekan} aria-current={i === position.index && position.phase !== "done" ? "step" : undefined}>
            {rooms.find(row => row.id === step.mekan)?.name}
            <span>{i < position.index || position.phase === "done" ? "Tamam" : i === position.index ? "Sırada" : "Bekliyor"}</span>
          </li>)}
        </ol>
        <div className="story-quest-preview">
          {position.phase === "done" ? <p role="status">Rota önizlemesi tamamlandı.</p> : current && room && <>
            <p><strong>{room.name}</strong> · {current.hedef}</p>
            {player && <p data-quest="current-player">Oyuncu: {player.name}</p>}
            {current.karakter && <p>Karakter: {room.actors.find(actor => actor.id === current.karakter)?.name}</p>}
            {dialogue && (position.phase === "inspect" || position.phase === "retry") && <fieldset className="story-quest-dialogue-choices">
              <legend>{dialogue.soru}</legend>
              {position.phase === "retry" && <p role="status">Bu cevap ipucunu açmadı. Yeniden dene.</p>}
              {dialogue.secenekler.map((option, i) => <button key={i} type="button" className="astral-pill"
                ref={i === 0 ? answerButton : undefined} onClick={() => turn(i === 0 ? "answer-first" : "answer-second")}>{option}</button>)}
            </fieldset>}
            {position.phase === "clue" && <>
              {dialogue && <p data-quest="guide-reply"><strong>Rehber:</strong> {dialogue.yanit}</p>}
              <p data-quest="clue"><strong>İpucu:</strong> {current.ipucu}</p>
            </>}
            {!dialogue && <button type="button" className="astral-pill" ref={clueButton} disabled={position.phase !== "inspect"} onClick={() => turn("clue")}>İpucunu incele</button>}
            {gate && position.phase === "clue" && <button type="button" className="astral-pill" ref={gateButton}
              onClick={() => turn("gate")}>Çıkış işaretini incele</button>}
            {gate && position.phase === "gate" && <p role="status" data-quest="gate-preview">
              {gate.cikis.ad} → {gate.varis.ad}. Yürüyüşü ve geçişi Godot’ta ayrıca dene.
            </p>}
            <button type="button" className="astral-pill" ref={nextButton}
              disabled={gate ? position.phase !== "gate" : position.phase !== "clue"} onClick={() => turn("next")}>
              {position.index === route.adimlar.length - 1 ? "Önizlemeyi tamamla" : "Sonraki durağa geç"}
            </button>
          </>}
        </div>
        <div className="aura-stage-actions">
          <button type="button" className="astral-pill" ref={restartButton} onClick={() => turn("open")}>Önizlemeyi yeniden başlat</button>
          <button type="button" className="astral-pill" onClick={() => turn("close")}>Önizlemeyi kapat</button>
        </div>
      </>}
  </fieldset>;
}
