import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { STORY_LIMIT } from "../spatial/storyCostumeDraft";
import { readStagingStory, STAGING_LIMIT, STAGE_FPS, type StageDraft, type StageReceipt, type StagingStory } from "../spatial/storyStagingDraft";
import {
  MONTAGE_LIMIT, MONTAGE_MAX_ROOMS, appendMontageRooms, inspectMontageFrame, makeStoryMontageReceipt,
  montageChapters, moveMontageRoom, readMontageRoom, readStoryMontage, replaceMontageRoom, type MontagePreview,
} from "../spatial/storyMontageDraft";
import "./localStoryMontage.css";

type Source = Readonly<{ bytes: ArrayBuffer; story: StagingStory }>;
type Edits = Readonly<{
  current: readonly StageDraft[]; undo: readonly (readonly StageDraft[])[]; redo: readonly (readonly StageDraft[])[];
}>;
const initial = (current: readonly StageDraft[] = []): Edits => ({ current, undo: [], redo: [] });
const message = (error: unknown) => error instanceof Error ? error.message : "Yerel kurgu dosyası okunamadı.";

export default function LocalStoryMontage({ blocked = false }: { blocked?: boolean }) {
  const available = useContext(DrawerImageVisibility) && !blocked;
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!available) setOpen(false); }, [available]);
  return <section className="astral-card" aria-label="Öykü mekân kurgusu">
    <h3>Öykü mekân kurgusu</h3>
    <p>Aynı öykünün iki veya üç mizansenini sırala, kesmeleri kare kare incele.</p>
    <button className="astral-pill" type="button" disabled={!available} aria-expanded={available && open}
      onClick={() => setOpen(value => !value)}>{open ? "Mekân kurgusunu kapat" : "Mekân kurgusunu aç"}</button>
    {open && available && <MontageWorkspace />}
  </section>;
}

function FileSelect({ label, take, disabled = false, many = false }: {
  label: string; take: (files: readonly File[]) => void; disabled?: boolean; many?: boolean;
}) {
  return <label className="aura-montage-file">{label}
    <input type="file" accept=".json,application/json" multiple={many} disabled={disabled} onChange={event => {
      const files = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = "";
      if (files.length) take(files);
    }} />
  </label>;
}

async function selectedBytes(file: File, cap: number) {
  if (!file.size || file.size > cap) throw Error("Seçilen dosya boş veya boyut sınırını aşıyor.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw Error("Dosya okunurken değişti.");
  return bytes;
}

function MontageWorkspace() {
  const [source, setSource] = useState<Source | null>(null);
  const [edit, setEdit] = useState<Edits>(() => initial());
  const [frame, setFrame] = useState(1);
  const [receipt, setReceipt] = useState<StageReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const epoch = useRef(0);
  const objectURL = useRef<string | null>(null);
  const chapters = useMemo(() => source ? montageChapters(source.story, edit.current) : [],
    [source, edit.current]);
  const preview = source ? inspectMontageFrame(source.story, edit.current, chapters, frame) : null;
  const durationFrames = chapters.at(-1)?.last ?? 1;
  const targetRoom = preview?.chapter.room;

  function forgetDownload() {
    if (objectURL.current) URL.revokeObjectURL(objectURL.current);
    objectURL.current = null;
  }
  useEffect(() => () => { epoch.current++; forgetDownload(); }, []);
  function invalidate() {
    const generation = ++epoch.current;
    forgetDownload();
    setReceipt(null);
    setBusy(false);
    setStatus("");
    return generation;
  }
  function frameFor(next: readonly StageDraft[], id?: string) {
    if (!source || !id) return 1;
    return montageChapters(source.story, next).find(item => item.room === id)?.first ?? 1;
  }
  function commit(next: readonly StageDraft[], room?: string, note = "Kurgu değişti. İndirmeden önce tekrar incele.") {
    if (next === edit.current) return;
    invalidate();
    setEdit(prev => ({ current: next, undo: [...prev.undo.slice(-11), prev.current], redo: [] }));
    setFrame(frameFor(next, room));
    setStatus(note);
  }
  function step(redo: boolean) {
    const room = targetRoom;
    const next = (redo ? edit.redo : edit.undo).at(-1);
    if (!next) return;
    invalidate();
    setEdit(redo
      ? { current: next, undo: [...edit.undo, edit.current], redo: edit.redo.slice(0, -1) }
      : { current: next, undo: edit.undo.slice(0, -1), redo: [...edit.redo, edit.current] });
    setFrame(frameFor(next, room));
    setStatus(redo ? "Kurgu değişikliği yinelendi." : "Kurgu değişikliği geri alındı.");
  }

  async function loadStory(file: File) {
    const at = invalidate();
    setBusy(true);
    try {
      const bytes = await selectedBytes(file, STORY_LIMIT);
      const story = readStagingStory(bytes);
      if (at !== epoch.current) return;
      if (story.rooms.length < 2) throw Error("Bu öyküde kurgulanabilecek iki oyunculu mekân yok.");
      setSource({ story, bytes });
      setEdit(initial());
      setFrame(1);
      setStatus("Öykü açıldı. Mizansenleri ayrı ayrı seç veya önceki kurgunu aç.");
    } catch (error) {
      if (at === epoch.current) setStatus(message(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  async function loadRooms(files: readonly File[]) {
    if (!source) return;
    const at = invalidate();
    setBusy(true);
    try {
      if (files.length > MONTAGE_MAX_ROOMS - edit.current.length) throw Error("Önce boş mekân yeri bırak.");
      const rooms = await Promise.all(files.map(async file => readMontageRoom(await selectedBytes(file, STAGING_LIMIT), source.story)));
      if (at !== epoch.current) return;
      const next = appendMontageRooms(edit.current, rooms, source.story);
      commit(next, rooms[0]?.mekan, "Mizansenler eklendi. Mekân sırasını ve kadrajları incele.");
    } catch (error) {
      if (at === epoch.current) setStatus(message(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  async function replaceRoom(id: string, file: File) {
    if (!source) return;
    const at = invalidate();
    setBusy(true);
    try {
      const room = readMontageRoom(await selectedBytes(file, STAGING_LIMIT), source.story);
      if (at !== epoch.current) return;
      commit(replaceMontageRoom(edit.current, id, room, source.story), id,
        "Mizansen yerinde değişti. Güncellenen kadrajı yeniden incele.");
    } catch (error) {
      if (at === epoch.current) setStatus(message(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  async function loadMontage(file: File) {
    if (!source) return;
    const at = invalidate();
    setBusy(true);
    try {
      const next = readStoryMontage(await selectedBytes(file, MONTAGE_LIMIT), source.story).sahneler;
      if (at !== epoch.current) return;
      commit(next, undefined, "Kurgu açıldı. İndirmeden önce sırasını ve kadrajlarını incele.");
    } catch (error) {
      if (at === epoch.current) setStatus(message(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  async function review() {
    if (!source) return;
    const at = invalidate();
    setBusy(true);
    try {
      const value = await makeStoryMontageReceipt(edit.current, source.bytes);
      if (at !== epoch.current) return;
      setReceipt(value);
      setStatus("Dosya izleri hazır. 3B üretim için ayrıca yerel onay verilir.");
    } catch (error) {
      if (at === epoch.current) setStatus(message(error));
    } finally { if (at === epoch.current) setBusy(false); }
  }
  function download() {
    if (!receipt) return;
    forgetDownload();
    const href = URL.createObjectURL(new Blob([receipt.bytes], { type: "application/json" }));
    objectURL.current = href;
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "oyku-mekan-kurgusu.json";
    anchor.click();
  }

  return <div className="aura-montage">
    <p>Dosyalar yalnızca bu panelde okunur. Panel kapanınca indirmediğin değişiklikler silinir.</p>
    <div className="aura-montage-files">
      <FileSelect label="Kurgu için öykü dosyası seç" take={files => void loadStory(files[0])} />
      <FileSelect label="Kurguda kullanılacak mizansenleri seç" disabled={!source || busy || edit.current.length >= MONTAGE_MAX_ROOMS}
        many take={files => void loadRooms(files)} />
      <FileSelect label="Önceki mekân kurgusunu aç" disabled={!source || busy} take={files => void loadMontage(files[0])} />
    </div>
    {source && <>
      <h4>{source.story.title}</h4>
      {!chapters.length && <p>Önce tek mekânlı atölyede oluşturduğun mizansenleri buraya ekle.</p>}
      {!!chapters.length && <ol className="aura-montage-order" aria-label="Mekânların kurgu sırası">
        {chapters.map((chapter, i) => <li key={chapter.room} data-montage-room={chapter.room}>
          <div className="aura-montage-room-head">
            <button type="button" className="astral-pill" aria-current={targetRoom === chapter.room ? "step" : undefined}
              onClick={() => setFrame(chapter.first)}>{chapter.label} · kare {chapter.first}–{chapter.last}</button>
            <span>{chapter.shotCount} çekim</span>
          </div>
          <div className="aura-montage-actions">
            <button type="button" className="astral-pill" disabled={busy || i === 0} aria-label={chapter.label + " öne al"}
              onClick={() => commit(moveMontageRoom(edit.current, chapter.room, -1), chapter.room)}>Öne al</button>
            <button type="button" className="astral-pill" disabled={busy || i === chapters.length - 1} aria-label={chapter.label + " arkaya al"}
              onClick={() => commit(moveMontageRoom(edit.current, chapter.room, 1), chapter.room)}>Arkaya al</button>
            <button type="button" className="astral-pill" disabled={busy} aria-label={chapter.label + " kurgudan çıkar"}
              onClick={() => commit(edit.current.filter(room => room.mekan !== chapter.room))}>Çıkar</button>
          </div>
          <FileSelect label={chapter.label + " yerine yeni mizansen seç"} disabled={busy}
            take={files => void replaceRoom(chapter.room, files[0])} />
          {!!chapter.problems.length && <ul aria-label={chapter.label + " kadraj sorunları"}>
            {chapter.problems.map((issue, j) => <li key={j}>{issue}</li>)}
          </ul>}
        </li>)}
      </ol>}
      {preview && <section aria-label="Mekânlar arası kare önizlemesi" className="aura-montage-preview">
        <label className="aura-montage-file">Kurgu önizleme karesi
          <input type="range" min={1} max={durationFrames} step={1} value={Math.min(frame, durationFrames)}
            onChange={event => setFrame(event.currentTarget.valueAsNumber)} />
        </label>
        <p data-montage-preview>{preview.chapter.label} · çekim {preview.shotIndex + 1} · yerel kare {preview.localFrame}</p>
        <p>{durationFrames} kare, {STAGE_FPS} kare/sn. Bu şematik görünüm gerçek 3B çıktıyı veya oynatmayı başlatmaz.</p>
        <MontageFrame preview={preview} />
      </section>}
      <div className="aura-montage-actions">
        <button type="button" className="astral-pill" disabled={busy || !edit.undo.length} onClick={() => step(false)}>Kurgu değişikliğini geri al</button>
        <button type="button" className="astral-pill" disabled={busy || !edit.redo.length} onClick={() => step(true)}>Kurgu değişikliğini yinele</button>
        <button type="button" className="astral-pill" disabled={busy || chapters.length < 2 || chapters.some(row => row.problems.length)}
          onClick={() => void review()}>Mekân kurgusunu incele</button>
        <button type="button" className="astral-pill" disabled={!receipt} onClick={download}>İncelenen mekân kurgusunu indir</button>
      </div>
      {receipt && <dl className="aura-montage-receipt">
        <dt>Öykü izi (SHA-256)</dt><dd><code data-montage="story">{receipt.storyHash}</code></dd>
        <dt>Kurgu izi (SHA-256)</dt><dd><code data-montage="plan">{receipt.planHash}</code></dd>
      </dl>}
    </>}
    <p role="status">{busy ? "Yerel dosya inceleniyor…" : status}</p>
  </div>;
}

function MontageFrame({ preview }: { preview: MontagePreview }) {
  const x = (n: number) => (Math.max(-2, Math.min(2, n)) + 1) * 112;
  const y = (n: number) => (1 - Math.max(-2, Math.min(2, n))) * 84;
  return <svg viewBox="0 0 224 168" role="img" aria-label={preview.chapter.label + " oyuncu kadrajı"}>
    <rect x={x(-.84)} y={y(.8)} width={x(.84) - x(-.84)} height={y(-.8) - y(.8)} className="stage-zone" />
    {preview.report.frames.map(({ actor, inFrame, box: [left, bottom, right, top] }) => <rect
      key={actor.id} x={x(left)} y={y(top)} width={x(right) - x(left)} height={y(bottom) - y(top)}
      className={inFrame ? "stage-marker" : "stage-out"} />)}
  </svg>;
}
