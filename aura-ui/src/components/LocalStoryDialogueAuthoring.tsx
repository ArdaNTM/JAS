import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { readCostumeStory, STORY_LIMIT, type CostumeStory } from "../spatial/storyCostumeDraft";
import {
  dialoguePreview, DIALOGUE_FPS, DIALOGUE_MAX_BYTES, DIALOGUE_MAX_FRAMES, DIALOGUE_MAX_KEYS,
  insertDialogueKey, isMouthPose, makeDialogueReceipt, MOUTH_POSES, newDialogueKeys,
  nextFreeDialogueFrame, readDialogueDraft, type DialogueKey, type DialoguePlan, type DialogueReceipt,
} from "../spatial/storyDialogueDraft";
import "./localStoryDialogueAuthoring.css";

export default function LocalStoryDialogueAuthoring({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility) && !blocked;
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!visible) setOpen(false); }, [visible]);
  return <section className="astral-card" aria-label="Karakter diyalog atölyesi">
    <h3>Karakter diyalog atölyesi</h3>
    <p>Öykündeki bir karakterin ağız hareketlerini kare kare tasarla. Mikrofon açılmaz, ses veya 3B model üretilmez.</p>
    <button className="astral-pill" type="button" disabled={!visible} aria-expanded={visible && open}
      onClick={() => setOpen(value => !value)}>{open ? "Diyalog atölyesini kapat" : "Diyalog atölyesini aç"}</button>
    {visible && open && <DialogueStudio />}
  </section>;
}

type Editing = Readonly<{ current: DialoguePlan; undo: readonly DialoguePlan[]; redo: readonly DialoguePlan[] }>;
type Source = Readonly<{ story: CostumeStory; bytes: ArrayBuffer }>;
const reset = (current: DialoguePlan): Editing => ({ current, undo: [], redo: [] });
const errorText = (error: unknown) => error instanceof Error ? error.message : "Yerel dosya incelenemedi.";

function LocalFile({ title, disabled = false, onPick }: {
  title: string; disabled?: boolean; onPick: (file: File) => void;
}) {
  return <label className="aura-dialogue-file">
    <span>{title}</span>
    <input type="file" accept=".json,application/json" disabled={disabled} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) onPick(file);
    }} />
  </label>;
}

function DialogueStudio() {
  const [source, setSource] = useState<Source | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [receipt, setReceipt] = useState<DialogueReceipt | null>(null);
  const [cursor, setCursor] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const life = useRef(0);
  const download = useRef<string | null>(null);
  const plan = editing?.current ?? null;
  const keys = plan?.kareler ?? [];
  const lastFrame = keys.at(-1)?.kare ?? 13;
  const actor = source?.story.cast.find(row => row.id === plan?.karakter);
  const free = nextFreeDialogueFrame(keys, cursor);

  function revoke() {
    if (download.current) URL.revokeObjectURL(download.current);
    download.current = null;
  }
  function invalidate() {
    life.current++;
    revoke();
    setReceipt(null);
    setPlaying(false);
    setBusy(false);
    setNote("");
  }
  useEffect(() => () => { life.current++; revoke(); }, []);
  useEffect(() => {
    if (!playing) return;
    let handle = 0;
    const began = performance.now();
    function advance(now: number) {
      const frame = Math.min(lastFrame, 1 + (now - began) * DIALOGUE_FPS / 1000);
      setCursor(frame);
      if (frame < lastFrame) handle = requestAnimationFrame(advance);
      else setPlaying(false);
    }
    handle = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(handle);
  }, [playing, lastFrame]);

  function commit(value: DialoguePlan) {
    invalidate();
    setEditing(prev => prev ? { current: value, undo: [...prev.undo.slice(-23), prev.current], redo: [] } : reset(value));
    setCursor(frame => Math.min(frame, value.kareler.at(-1)?.kare ?? 1));
  }
  function shift(direction: "undo" | "redo") {
    const next = editing?.[direction].at(-1);
    if (!editing || !next) return;
    invalidate();
    const previous = editing.current;
    setEditing(direction === "undo"
      ? { current: next, undo: editing.undo.slice(0, -1), redo: [...editing.redo, previous] }
      : { current: next, undo: [...editing.undo, previous], redo: editing.redo.slice(0, -1) });
    setCursor(frame => Math.min(frame, next.kareler.at(-1)?.kare ?? 1));
  }
  async function pickStory(file: File) {
    invalidate();
    const stamp = life.current;
    setBusy(true);
    try {
      if (!file.size || file.size > STORY_LIMIT) throw new Error("Öykü dosyası boş veya 32 KiB sınırını aşıyor.");
      const bytes = await file.arrayBuffer();
      const story = readCostumeStory(bytes);
      if (stamp !== life.current) return;
      setSource({ story, bytes });
      setEditing(reset({ surum: 1, karakter: story.cast[0].id, kareler: newDialogueKeys() }));
      setCursor(1);
      setNote("Öykü açıldı. Düzenlemek için karakteri seç.");
    } catch (error) {
      if (stamp === life.current) setNote(errorText(error));
    } finally { if (stamp === life.current) setBusy(false); }
  }
  async function pickPlan(file: File) {
    if (!source) return;
    invalidate();
    const stamp = life.current;
    setBusy(true);
    try {
      if (!file.size || file.size > DIALOGUE_MAX_BYTES) throw new Error("Diyalog planı boş veya 8 KiB sınırını aşıyor.");
      const value = readDialogueDraft(await file.arrayBuffer(), source.story);
      if (stamp !== life.current) return;
      commit(value);
      setCursor(1);
      setNote("Diyalog planı açıldı. İndirmeden önce tekrar incele.");
    } catch (error) {
      if (stamp === life.current) setNote(errorText(error));
    } finally { if (stamp === life.current) setBusy(false); }
  }
  async function review() {
    if (!source || !plan) return;
    invalidate();
    const stamp = life.current;
    setBusy(true);
    try {
      const result = await makeDialogueReceipt(plan, source.story, source.bytes);
      if (stamp !== life.current) return;
      setReceipt(result);
      setNote("Dosya izleri hazır. İndirme, Blender üretimi için onay değildir.");
    } catch (error) {
      if (stamp === life.current) setNote(errorText(error));
    } finally { if (stamp === life.current) setBusy(false); }
  }
  function save() {
    if (!receipt) return;
    revoke();
    const uri = URL.createObjectURL(new Blob([receipt.bytes], { type: "application/json" }));
    download.current = uri;
    const anchor = document.createElement("a");
    anchor.href = uri;
    anchor.download = "oyku-diyalogu.json";
    anchor.click();
  }
  function updateKey(index: number, patch: Partial<DialogueKey>) {
    if (!plan) return;
    const at = keys[index];
    if (patch.kare !== undefined) {
      const low = (keys[index - 1]?.kare ?? 0) + 1;
      const high = (keys[index + 1]?.kare ?? DIALOGUE_MAX_FRAMES + 1) - 1;
      if (!Number.isInteger(patch.kare) || patch.kare < Math.max(low, index === keys.length - 1 ? 13 : 1) || patch.kare > high) return;
    }
    const next = { ...at, ...patch };
    if (next.kare === at.kare && next.agiz === at.agiz) return;
    commit({ ...plan, kareler: keys.map((row, i) => i === index ? next : row) });
  }

  return <div className="aura-dialogue">
    <p>Bir öykü JSON dosyasıyla çalış. Paneli kapatırsan indirmediğin değişiklikler silinir.</p>
    <div className="aura-dialogue-actions">
      <LocalFile title="Diyalog için öykü dosyası seç" onPick={file => void pickStory(file)} />
      <LocalFile title="Diyalog taslağı aç" disabled={!source || busy} onPick={file => void pickPlan(file)} />
    </div>
    {source && plan && <>
      <h4>{source.story.title}</h4>
      <label className="aura-dialogue-field">Konuşan karakter
        <select value={plan.karakter} onChange={event => commit({ ...plan, karakter: event.currentTarget.value })}>
          {source.story.cast.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}
        </select>
      </label>
      {actor && <small>{actor.role} · {actor.location}</small>}
      <div className="aura-dialogue-preview">
        <MouthDiagram keys={keys} frame={cursor} />
        <div>
          <p>Şematik önizleme. Gerçek ağ ve hareket Blender/Godot çıktısında incelenir.</p>
          <label className="aura-dialogue-field">Önizleme karesi
            <input type="range" min={1} max={lastFrame} step={1} value={Math.round(cursor)}
              onChange={event => { setPlaying(false); setCursor(event.currentTarget.valueAsNumber); }} />
          </label>
          <p>Kare {Math.round(cursor)} / {lastFrame} · {DIALOGUE_FPS} kare/sn</p>
          <button type="button" className="astral-pill" onClick={() => setPlaying(value => !value)}>
            {playing ? "Önizlemeyi duraklat" : "Önizlemeyi oynat"}
          </button>
        </div>
      </div>
      <fieldset className="aura-dialogue-timeline">
        <legend>Ağız anahtarları ({keys.length}/{DIALOGUE_MAX_KEYS})</legend>
        <ol>
          {keys.map((key, index) => {
            const first = index === 0, last = index === keys.length - 1;
            return <li key={index}>
              <label>Kare {index + 1}
                <input type="number" min={Math.max((keys[index - 1]?.kare ?? 0) + 1, last ? 13 : 1)}
                  max={(keys[index + 1]?.kare ?? DIALOGUE_MAX_FRAMES + 1) - 1} value={key.kare} disabled={first}
                  onChange={event => updateKey(index, { kare: event.currentTarget.valueAsNumber })} />
              </label>
              <label>Biçim {index + 1}
                <select value={key.agiz} disabled={first || last} onChange={event => {
                  const value = event.currentTarget.value;
                  if (isMouthPose(value)) updateKey(index, { agiz: value });
                }}>
                  {Object.entries(MOUTH_POSES).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
                </select>
              </label>
              <button type="button" className="astral-pill" aria-label={`Kare ${key.kare} anahtarına git`}
                onClick={() => { setPlaying(false); setCursor(key.kare); }}>Git</button>
              {!first && !last && <button type="button" className="astral-pill" aria-label={`Kare ${key.kare} anahtarını kaldır`}
                disabled={keys.length <= 4} onClick={() => commit({ ...plan, kareler: keys.filter((_, i) => i !== index) })}>Kaldır</button>}
            </li>;
          })}
        </ol>
        <button type="button" className="astral-pill" disabled={free === null || keys.length >= DIALOGUE_MAX_KEYS}
          onClick={() => {
            if (free === null) return;
            const updated = insertDialogueKey(keys, free, "e");
            if (updated) { commit({ ...plan, kareler: updated }); setCursor(free); }
          }}>Ara anahtar ekle</button>
      </fieldset>
      <div className="aura-dialogue-actions">
        <button type="button" className="astral-pill" disabled={!editing?.undo.length} onClick={() => shift("undo")}>Diyaloğu geri al</button>
        <button type="button" className="astral-pill" disabled={!editing?.redo.length} onClick={() => shift("redo")}>Diyaloğu yinele</button>
        <button type="button" className="astral-pill" disabled={busy} onClick={() => void review()}>Diyalog planını incele</button>
        <button type="button" className="astral-pill" disabled={!receipt} onClick={save}>İncelenen diyalog planını indir</button>
      </div>
      {receipt && <dl className="aura-dialogue-hashes">
        <dt>Öykü izi (SHA-256)</dt><dd><code>{receipt.storyHash}</code></dd>
        <dt>Diyalog izi (SHA-256)</dt><dd><code>{receipt.planHash}</code></dd>
      </dl>}
    </>}
    <p role="status">{busy ? "Yerel dosya inceleniyor…" : note}</p>
  </div>;
}

function MouthDiagram({ keys, frame }: { keys: readonly DialogueKey[]; frame: number }) {
  const { width, height, spread } = dialoguePreview(keys, frame);
  const x = 56 - width / 2, right = 56 + width / 2;
  const top = 36 - height / 2, bottom = 36 + height / 2;
  return <svg viewBox="0 0 112 72" aria-hidden="true" focusable="false">
    <path d={`M${x},36 Q56,${top - spread} ${right},36 Q56,${bottom + spread} ${x},36 Z`}
      fill="#17111d" stroke="#ffc2a3" strokeWidth="2" />
    {height > 6 && <path d={`M${x + 5},34 Q56,${top + 2} ${right - 5},34`}
      fill="none" stroke="#e8c8bd" opacity=".8" />}
  </svg>;
}
