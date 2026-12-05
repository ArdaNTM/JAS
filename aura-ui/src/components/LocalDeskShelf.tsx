import { useEffect, useRef, useState } from "react";
import AssemblyEnvelopeFit from "./AssemblyEnvelopeFit";
import { reviewDeskShelfDimensions, makeDeskShelf, SAMPLE_SHELF, SHELF_FIELDS, type DeskShelf, type ShelfEdit } from "../spatial/deskShelf";
import { startGeometryHistory, stepGeometryRevision } from "../spatial/geometryRevisionHistory";
import { applyDeskShelfProject, previewDeskShelfProject, saveDeskShelfProject, type ShelfProjectPreview } from "../spatial/deskShelfProject";
import { parseMeasurement } from "../spatial/orthographicEnvelope";
import { confirmShelfDimensionCommand, formatShelfDimensionCommand, parseShelfDimensionCommand,
  previewShelfDimensionCommand, SHELF_COMMAND_FIELDS, type ShelfCommandPreview, type ShelfDimensionCommand } from "../spatial/deskShelfCommand";

const LABELS = { width: "Tabla genişliği", depth: "Tabla derinliği", clearHeight: "Raf altı yüksekliği",
  thickness: "Parça kalınlığı", inset: "İki desteğin kenardan payı" };
const editValues = (shape: ShelfEdit) => Object.fromEntries(SHELF_FIELDS.map(field => [field, String(shape[field])]));
const fmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export function DeskShelfFront({ draft }: { draft: DeskShelf }) {
  const { width, clearHeight, thickness, depth } = draft.dimensions;
  const height = clearHeight + thickness;
  const scale = Math.min(290 / width, 124 / height);
  return <>
    <p>Destekler arası net açıklık: {fmt.format(draft.opening)} × {fmt.format(clearHeight)} mm.
      {" "}Toplam genişlik × yükseklik × derinlik: {fmt.format(width)} × {fmt.format(height)} × {fmt.format(depth)} mm.</p>
    <svg viewBox="0 0 320 148" width="320" height="148" className="max-w-full" role="img" aria-label="Rafın üç parçalı ön görünüşü">
      {draft.parts.map(({ name, center: [x, y], size: [w, h] }) =>
        <rect key={name} x={160 + (x - w / 2) * scale} y={136 - (y + h / 2) * scale} width={w * scale}
          height={h * scale} fill={name === "Tabla" ? "#499cbd" : "#236587"} stroke="#a5e5f7" />)}
    </svg>
  </>;
}

export default function LocalDeskShelf({ voiceInput = null, onVoiceInputUsed }: {
  voiceInput?: ShelfDimensionCommand | null;
  onVoiceInputUsed?: (input: ShelfDimensionCommand) => void;
} = {}) {
  const [values, setValues] = useState(() => editValues(SAMPLE_SHELF));
  const [history, setHistory] = useState(() => startGeometryHistory<DeskShelf>());
  const [dirty, setDirty] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [proposed, setProposed] = useState<ShelfCommandPreview | null>(null);
  const [project, setProject] = useState<ShelfProjectPreview | null>(null);
  const draft = dirty || proposed || project ? null : history.current;
  const [operation, setBusy] = useState<"project" | "glb" | null>(null);
  const busy = operation !== null;
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const destination = useRef<HTMLDetailsElement>(null);
  const lastVoiceInput = useRef<ShelfDimensionCommand | null>(null);

  useEffect(() => {
    const panel = destination.current;
    if (!voiceInput || !panel || busy || project || lastVoiceInput.current === voiceInput) return;
    lastVoiceInput.current = voiceInput;
    onVoiceInputUsed?.(voiceInput);
    panel.open = true;
    setInstruction(formatShelfDimensionCommand(voiceInput));
    const next = dirty ? null : previewShelfDimensionCommand(history, voiceInput);
    setProposed(next);
    setNotice(dirty ? "Önce formdaki düzenlemeyi incele veya bırak; ardından ses metninden gelen ölçüyü önizle."
      : next ? "" : "Ölçü geçersiz veya mevcut ölçüyle aynı.");
  }, [busy, dirty, history, onVoiceInputUsed, project, voiceInput]);

  function step(direction: "undo" | "redo") {
    if (busy || dirty || proposed || project) return;
    const next = stepGeometryRevision(history, direction);
    if (next === history || !next.current) return;
    generation.current++;
    setHistory(next); setValues(editValues(next.current.dimensions));
    setNotice(direction === "undo" ? "Önceki incelenen raf ölçüleri geri getirildi." : "Sonraki incelenen raf ölçüleri geri getirildi.");
  }

  function saveProject() {
    if (!draft || busy || !destination.current?.open) return;
    const blob = saveDeskShelfProject(history);
    if (!blob) { setNotice("Raf proje dosyası hazırlanamadı."); return; }
    try {
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url; link.download = "aura-temsili-masa-rafi.json"; link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setNotice("Yalnızca incelenen raf ölçüleri proje dosyasına yazıldı.");
    } catch { setNotice("Raf proje dosyası indirilemedi."); }
  }

  async function openProject(file: File) {
    const panel = destination.current;
    if (busy || dirty || proposed || project || !panel?.open) return;
    const token = ++generation.current;
    function valid() { return token === generation.current && panel?.isConnected && panel.open; }
    setBusy("project"); setNotice("");
    const preview = await previewDeskShelfProject(file, history);
    if (!valid()) return;
    setBusy(null);
    setProject(preview);
    setNotice(preview ? "" : "Bu dosya desteklenen raf projesi değil veya ölçüleri geçersiz.");
  }

  async function download() {
    const panel = destination.current;
    if (!draft || busy || !panel?.open) return;
    const token = ++generation.current;
    const valid = () => token === generation.current && panel.isConnected && panel.open;
    setBusy("glb"); setNotice("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const bytes = await exportCreativeGlb(makeDeskShelf(draft));
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = "aura-temsili-masa-rafi.glb"; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setNotice("Raf taslağı indirme için hazır.");
    } catch { if (valid()) setNotice("Rafın GLB dosyası hazırlanamadı."); }
    finally { if (valid()) setBusy(null); }
  }

  return <details ref={destination} className="astral-card" onToggle={event => {
    if (!event.currentTarget.open) { generation.current++; setBusy(null); setHistory(startGeometryHistory()); setDirty(false); setValues(editValues(SAMPLE_SHELF)); setInstruction(""); setProposed(null); setProject(null); setNotice(""); }
  }}>
    <summary>Temsili masa rafı tasarla</summary>
    <p>Tabla ve iki simetrik desteği ayrı parçalar olarak düzenle. Bu taslak yük, dayanıklılık veya üretim hesabı yapmaz.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (busy || project || !destination.current?.open) return;
      setProposed(null); generation.current++;
      const [width, depth, clearHeight, thickness, inset] = SHELF_FIELDS.map(field => parseMeasurement(values[field]));
      const next = reviewDeskShelfDimensions(history, { width, depth, clearHeight, thickness, inset });
      if (next) { setHistory(next); setDirty(false); } else setDirty(true);
      setNotice(next ? "" : "Ölçüleri verilen aralıklarda tut. Destekler arasında en az 20 mm kalmalı.");
    }}>
      <fieldset disabled={busy || Boolean(project)}>
        <legend>Raf ölçüleri (mm)</legend>
        {SHELF_FIELDS.map((field, i) => <label key={field}>{LABELS[field]} ({["100–1.600", "40–800", "20–700", "4–60", "0–300"][i]} mm)
          <input type="text" inputMode="decimal" maxLength={9} value={values[field]} onChange={event => {
            const value = event.currentTarget.value;
            generation.current++;
            setValues(previous => ({ ...previous, [field]: value })); setProposed(null); setDirty(true); setNotice("");
          }} />
        </label>)}
        <button type="submit" className="astral-pill">Raf ölçülerini incele</button>
      </fieldset>
    </form>
    <form onSubmit={event => {
      event.preventDefault();
      if (busy || dirty || project || !destination.current?.open) return;
      const edit = parseShelfDimensionCommand(instruction);
      const next = edit && previewShelfDimensionCommand(history, edit);
      setProposed(next || null);
      setNotice(!edit ? "Tek bir raf ölçüsü ve birim yaz. Örnek: Rafın derinliğini 250 mm yap."
        : !next ? "Ölçü geçersiz veya mevcut ölçüyle aynı." : "");
    }}>
      <fieldset disabled={busy || dirty || Boolean(project)}>
        <legend>Türkçe komutla raf ölçüsünü düzenle</legend>
        <label>Raf ölçüsü komutu
          <input type="text" maxLength={128} value={instruction} placeholder="Rafın derinliğini 250 mm yap"
            onChange={event => { setInstruction(event.currentTarget.value); setProposed(null); setNotice(""); }} />
        </label>
        <button type="submit" className="astral-pill">Komutu önizle</button>
      </fieldset>
    </form>
    {proposed && <section aria-label="Raf ölçüsü değişiklik önizlemesi">
      <p>{SHELF_COMMAND_FIELDS[proposed.command.field].label}: {fmt.format(proposed.before)} → {fmt.format(proposed.command.millimetres)} mm. Henüz uygulanmadı.</p>
      <DeskShelfFront draft={proposed.geometry} />
      <button type="button" className="astral-pill" disabled={busy || dirty} onClick={() => {
        if (busy || dirty || project || !destination.current?.open) return;
        const next = confirmShelfDimensionCommand(history, proposed);
        setProposed(null);
        if (!next?.current) { setNotice("Raf değişti. Komutu yeniden önizle."); return; }
        generation.current++;
        setHistory(next); setValues(editValues(next.current.dimensions)); setInstruction("");
        setNotice("Raf ölçüsü uygulandı.");
      }}>Ölçüyü uygula</button>
      <button type="button" className="astral-pill" onClick={() => { setProposed(null); setNotice("Önizlemeden vazgeçildi."); }}>
        Önizlemeden vazgeç
      </button>
    </section>}
    <fieldset disabled={busy || dirty || Boolean(proposed) || Boolean(project)}>
      <legend>Yerel raf projesi</legend>
      <label>Raf proje dosyası seç (JSON, en fazla 1 KiB)
        <input type="file" accept=".json,application/json" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void openProject(file);
        }} />
      </label>
      <p>Dosya bu cihazda kalır. Yalnızca ölçüler okunur; mevcut model sen uygulayana kadar değişmez.</p>
    </fieldset>
    {project && <section aria-label="Raf proje dosyası önizlemesi">
      <p>Henüz uygulanmadı.</p>
      <DeskShelfFront draft={project.geometry} />
      <dl>{SHELF_FIELDS.map(field => <div key={field}>
        <dt>{LABELS[field]}</dt><dd>{fmt.format(project.geometry.dimensions[field])} mm</dd>
      </div>)}</dl>
      <button type="button" className="astral-pill" onClick={() => {
        if (busy || dirty || !destination.current?.open) return;
        const next = applyDeskShelfProject(history, project);
        setProject(null);
        if (!next?.current) { setNotice("Raf değişti. Proje dosyasını yeniden seç."); return; }
        generation.current++;
        setHistory(next); setValues(editValues(next.current.dimensions)); setInstruction("");
        setNotice("Projedeki raf ölçüleri uygulandı.");
      }}>Proje ölçülerini uygula</button>
      <button type="button" className="astral-pill" onClick={() => {
        setProject(null); setNotice("Proje önizlemesi kapatıldı; raftaki ölçüler değişmedi.");
      }}>Proje önizlemesini kapat</button>
    </section>}
    {history.current && !proposed && !project && (dirty
      ? <button type="button" className="astral-pill" disabled={busy} onClick={() => {
          if (!history.current) return;
          generation.current++; setValues(editValues(history.current.dimensions)); setDirty(false);
          setNotice("İncelenmemiş raf ölçüleri bırakıldı.");
        }}>İncelenmemiş değişiklikleri bırak</button>
      : <>
          <button type="button" className="astral-pill" disabled={busy || !history.past.length} onClick={() => step("undo")}>Raf değişikliğini geri al</button>
          <button type="button" className="astral-pill" disabled={busy || !history.future.length} onClick={() => step("redo")}>Raf değişikliğini yinele</button>
        </>)}
    {draft && <>
      <DeskShelfFront draft={draft} />
      <AssemblyEnvelopeFit key={SHELF_FIELDS.map(field => draft.dimensions[field]).join(":")} build={() => makeDeskShelf(draft)} />
      <button type="button" className="astral-pill" disabled={busy} onClick={saveProject}>
        İncelenen rafı proje olarak indir
      </button>
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void download()}>
        {operation === "glb" ? "Rafın dosyası hazırlanıyor…" : "İncelenen rafı GLB olarak indir"}
      </button>
    </>}
    {operation === "project" && <p role="status">Raf proje dosyası okunuyor…</p>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
