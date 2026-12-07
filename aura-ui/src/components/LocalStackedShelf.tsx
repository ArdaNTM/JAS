import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { startGeometryHistory, stepGeometryRevision } from "../spatial/geometryRevisionHistory";
import { applyStackedShelf, makeStackedShelf, parseStackedShelfBrief, previewStackedShelf, STACKED_SHELF_SAMPLE,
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
  const [voiceReview, setVoiceReview] = useState(false);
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
    generation.current++; pending.current = null; setBusy(false); setReview(null); setVoiceReview(false); setInput(""); setStatus("");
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
    setVoiceReview(Boolean(proposal));
    setStatus(proposal ? "" : "Ses taslağındaki ölçüler uygulanan taslakla aynı.");
  }, [voiceDraft, onVoiceDraftUsed, visible, blocked, busy, history, input]);

  const open = () => allowed.current && panel.current?.isConnected && panel.current.open;
  function cancel() {
    generation.current++;
    pending.current = null;
    setReview(null); setVoiceReview(false); setBusy(false); setStatus("");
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
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = "aura-katli-duvar-rafi.glb"; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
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
      {review && <section aria-label="Uygulanmamış raf taslağı">
        <p>{voiceReview ? "İncelenen Türkçe ses metninden hazırlandı. " : ""}Her kat ayrı parçadır. Henüz uygulanmadı.</p>
        <StackedShelfFront draft={review.draft} />
        <button type="button" className="astral-pill" onClick={() => {
          if (!open() || pending.current !== review || review.base !== history) return;
          cancel(); setHistory(current => applyStackedShelf(current, review));
        }}>Raf taslağını uygula</button>
        <button type="button" className="astral-pill" onClick={cancel}>Raf önizlemesini kapat</button>
      </section>}
      {history.current && <section aria-label="Uygulanan raf taslağı">
        <StackedShelfFront draft={history.current} />
        <button type="button" className="astral-pill" disabled={Boolean(review) || !history.past.length} onClick={() => {
          if (!open() || pending.current) return;
          cancel(); setHistory(current => stepGeometryRevision(current, "undo"));
        }}>Raf değişikliğini geri al</button>
        <button type="button" className="astral-pill" disabled={Boolean(review)} onClick={() => void save()}>Uygulanan rafı GLB olarak indir</button>
      </section>}
    </fieldset>
    <p role="status">{status}</p>
  </details>;
}
