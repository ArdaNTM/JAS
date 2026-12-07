import { useContext, useLayoutEffect, useRef, useState } from "react";
import { formatStackedShelfBrief } from "../spatial/stackedShelfBrief";
import { readStackedShelfProjectFile, saveStackedShelfFile, saveStackedShelfHistoryFile } from "../spatial/stackedShelfFile";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { startGeometryHistory, stepGeometryRevision } from "../spatial/geometryRevisionHistory";
import { applyStackedShelf, makeStackedShelf, parseStackedShelfBrief, previewStackedShelf, previewStackedShelfHistory, STACKED_SHELF_SAMPLE,
  type StackedShelf, type StackedShelfReview } from "../spatial/stackedShelfPlan";

export function StackedShelfFront({ draft }: { draft: StackedShelf }) {
  const widest = Math.max(...draft.levels.map(level => level.width));
  const top = draft.levels.at(-1)!.height + draft.thickness / 2;
  return <section aria-label="Raf katları">
    <svg viewBox={`${-widest / 2 - 12} -12 ${widest + 24} ${top + 24}`} className="h-32 w-full" role="img"
      aria-label="Duvar rafı katlarının ölçekli ön görünüşü">
      {draft.levels.map(level => <rect key={level.id} x={-level.width / 2} y={top - level.height - draft.thickness / 2}
        width={level.width} height={draft.thickness} fill="#499cbd" />)}
    </svg>
    <ol>{draft.levels.map(level => <li key={level.id}>{level.label}: {level.width} mm genişlik</li>)}</ol>
    <p>Temsili ölçüler: {draft.depth} mm derinlik, {draft.thickness} mm kalınlık, katlar arasında {draft.pitch} mm merkez aralığı.
      Duvar bağlantıları ve taşıma kapasitesi modellenmez.</p>
  </section>;
}

export default function LocalStackedShelf({ blocked = false, voiceDraft, onVoiceDraftUsed }: {
  blocked?: boolean; voiceDraft?: StackedShelf | null; onVoiceDraftUsed?: (draft: StackedShelf) => void;
}) {
  const visible = useContext(DrawerImageVisibility);
  const [history, setHistory] = useState(startGeometryHistory<StackedShelf>);
  const [input, setInput] = useState("");
  const [review, setReview] = useState<StackedShelfReview | null>(null);
  const [reviewSource, setReviewSource] = useState<"voice" | "file" | "fileHistory" | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  const generation = useRef(0);
  const allowed = useRef(false);
  const consumed = useRef<StackedShelf | null>(null);
  const pending = useRef<StackedShelfReview | null>(null);
  useLayoutEffect(() => {
    allowed.current = visible && !blocked;
    return () => { allowed.current = false; generation.current++; pending.current = null; };
  }, [visible, blocked]);
  useLayoutEffect(() => {
    if (visible && !blocked) return;
    generation.current++; pending.current = null; setBusy(false); setReview(null); setReviewSource(null); setInput(""); setStatus("");
  }, [visible, blocked]);

  useLayoutEffect(() => {
    if (!voiceDraft || !onVoiceDraftUsed) { consumed.current = null; return; }
    if (!visible || !panel.current?.isConnected || consumed.current === voiceDraft) return;
    consumed.current = voiceDraft;
    onVoiceDraftUsed(voiceDraft);
    if (blocked) return;
    panel.current.open = true;
    if (input.trim() || pending.current || busy) {
      setStatus("Yazdığın taslak korundu. Ses önizlemesi açılmadı.");
      return;
    }
    const proposal = previewStackedShelf(history, voiceDraft);
    pending.current = proposal;
    setReview(proposal);
    setReviewSource(proposal ? "voice" : null);
    setStatus(proposal ? "" : "Ses taslağındaki ölçüler uygulanan taslakla aynı.");
  }, [voiceDraft, onVoiceDraftUsed, visible, blocked, busy, history, input]);

  const open = () => allowed.current && panel.current?.isConnected && panel.current.open;
  function cancel() {
    generation.current++;
    pending.current = null;
    setReview(null); setReviewSource(null); setBusy(false); setStatus("");
  }
  function change(text: string) { if (open()) { cancel(); setInput(text); } }
  function preview() {
    if (!open() || busy) return;
    cancel();
    const result = parseStackedShelfBrief(input);
    if (result.kind !== "ready") {
      setStatus(result.kind === "count" ? "Her kat için bir genişlik yaz. Kat sayısı ile genişlik sayısı eşit olmalı."
        : result.kind === "bounds" ? "Genişlik 100–1500 mm arasında, tam milimetre olmalı."
        : "Komut biçimini kontrol et. Örnek komutu kendi ölçülerinle düzenleyebilirsin.");
      return;
    }
    const next = previewStackedShelf(history, result.draft);
    pending.current = next;
    setReview(next);
    if (!next) setStatus("Bu ölçüler uygulanan taslakla aynı.");
  }
  function downloadLocal(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement("a");
      a.href = url; a.download = name; a.click();
    } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  async function openFile(file: File) {
    if (!open()) return;
    cancel();
    const token = generation.current;
    const valid = () => generation.current === token && open();
    setBusy(true);
    const geometry = await readStackedShelfProjectFile(file);
    if (!valid()) return;
    setBusy(false);
    if (!geometry) { setStatus("Raf proje dosyası okunamadı. AURA'nın 1 KiB'a kadar olan raf JSON dosyasını seç."); return; }
    const proposal = geometry.version === 1 ? previewStackedShelf(history, geometry.draft)
      : previewStackedShelfHistory(history, geometry.history);
    pending.current = proposal;
    setReview(proposal);
    setReviewSource(proposal ? (geometry.version === 1 ? "file" : "fileHistory") : null);
    if (!proposal) setStatus("Dosyadaki ölçüler uygulanan taslakla aynı.");
  }
  function saveFile(withHistory = false) {
    if (!open() || !history.current || pending.current || review || busy) return;
    try {
      const file = withHistory ? saveStackedShelfHistoryFile(history) : saveStackedShelfFile(history.current);
      if (!file) throw new Error("invalid project");
      downloadLocal(file, withHistory ? "aura-katli-duvar-rafi-gecmisli.json" : "aura-katli-duvar-rafi.json");
      setStatus(withHistory ? "Raf projesi düzenleme geçmişiyle hazırlandı." : "Düzenlenebilir raf projesi JSON olarak hazırlandı.");
    } catch { setStatus("Raf projesi dosyası hazırlanamadı."); }
  }
  async function save() {
    if (!open() || !history.current || pending.current || review || busy) return;
    const token = ++generation.current;
    const valid = () => generation.current === token && open();
    setBusy(true); setStatus("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const bytes = await exportCreativeGlb(makeStackedShelf(history.current));
      if (!valid()) return;
      downloadLocal(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-katli-duvar-rafi.glb");
      setStatus("Uygulanan raf taslağı GLB olarak hazırlandı.");
    } catch { if (valid()) setStatus("Raf taslağının GLB dosyası hazırlanamadı."); }
    finally { if (valid()) setBusy(false); }
  }
  return <details className="astral-card" ref={panel} onToggle={event => {
    if (!event.currentTarget.open) { cancel(); setInput(""); }
  }}>
    <summary>Türkçe komutla katlı duvar rafı tasarla</summary>
    <fieldset disabled={blocked || !visible || busy}>
      <legend>Alttan üste kat genişlikleri</legend>
      <label>Türkçe raf komutu
        <input className="block w-full" type="text" maxLength={180} value={input} onChange={event => change(event.currentTarget.value)} />
      </label>
      <button type="button" className="astral-pill" onClick={() => change(STACKED_SHELF_SAMPLE)}>Örnek komutu doldur</button>
      <button type="button" className="astral-pill" disabled={!input.trim()} onClick={preview}>Raf taslağını önizle</button>
      <label className="block">Düzenlenebilir raf projesi aç (.json)
        <input type="file" accept=".json,application/json" onChange={event => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) void openFile(selected);
        }} />
      </label>
      {review && <section aria-label="Uygulanmamış raf taslağı">
        <p>{reviewSource === "voice" ? "İncelenen Türkçe ses metninden hazırlandı. " : reviewSource === "file" ? "Yerel raf proje dosyasından hazırlandı. " : ""}Her kat ayrı parçadır. Henüz uygulanmadı.</p>
        <StackedShelfFront draft={review.draft} />
        {reviewSource === "fileHistory" && <p>Dosyada geri alınabilecek {review.next.past.length} ve yinelenebilecek {review.next.future.length} düzenleme var. Uygularsan bu çalışma alanındaki mevcut geçmiş bu dosyadakiyle değişir.</p>}
        <button type="button" className="astral-pill" onClick={() => {
          if (!open() || pending.current !== review || review.base !== history) return;
          cancel(); setHistory(current => applyStackedShelf(current, review));
        }}>{reviewSource === "fileHistory" ? "Dosyadaki rafı ve geçmişi uygula" : "Raf taslağını uygula"}</button>
        <button type="button" className="astral-pill" onClick={cancel}>Raf önizlemesini kapat</button>
      </section>}
      {history.current && <section aria-label="Uygulanan raf taslağı">
        <StackedShelfFront draft={history.current} />
        <button type="button" className="astral-pill" disabled={Boolean(review) || !history.past.length} onClick={() => {
          if (!open() || pending.current) return;
          cancel(); setHistory(current => stepGeometryRevision(current, "undo"));
        }}>Raf değişikliğini geri al</button>
        <button type="button" className="astral-pill" disabled={Boolean(review) || !history.future.length} onClick={() => {
          if (!open() || pending.current) return;
          cancel(); setHistory(current => stepGeometryRevision(current, "redo"));
        }}>Raf değişikliğini yinele</button>
        <button type="button" className="astral-pill" disabled={Boolean(review) || Boolean(input.trim())} onClick={() => {
          if (!history.current || pending.current || input.trim()) return;
          change(formatStackedShelfBrief(history.current));
        }}>Uygulanan ölçüleri boş komut alanına al</button>
        {input.trim() && <button type="button" className="astral-pill" onClick={() => change("")}>Yazılı komutu temizle</button>}
        <button type="button" className="astral-pill" disabled={Boolean(review)} onClick={() => saveFile()}>Düzenlenebilir raf projesini kaydet</button>
        <button type="button" className="astral-pill" disabled={Boolean(review) || !(history.past.length || history.future.length)}
          onClick={() => saveFile(true)}>Raf projesini düzenleme geçmişiyle kaydet</button>
        <button type="button" className="astral-pill" disabled={Boolean(review)} onClick={() => void save()}>Uygulanan rafı GLB olarak indir</button>
      </section>}
    </fieldset>
    {busy && <button type="button" className="astral-pill" onClick={cancel}>Hazırlığı iptal et</button>}
    <p role="status">{status}</p>
  </details>;
}
