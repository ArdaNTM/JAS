import { useState } from "react";
import { previewReliefWidth, type ReliefWidthHistory, type ReliefWidthProposal } from "./reliefWidthEdit";

const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export function ReliefWidthPreview({ proposal }: { proposal: ReliefWidthProposal }) {
  return <p role="status">Birleşik rölyef genişliği: {format.format(proposal.base.current)} → {format.format(proposal.width)} model birimi.
    Katmanlar orantılı ölçeklenir; kalınlık değişmez.</p>;
}

export default function ReliefWidthEditor({ history, onApply, onUndo }: {
  history: ReliefWidthHistory; onApply: (proposal: ReliefWidthProposal) => void; onUndo: () => void;
}) {
  const [command, setCommand] = useState("");
  const [review, setReview] = useState<ReliefWidthProposal | null>(null);
  const [invalid, setInvalid] = useState(false);
  const preview = review?.base === history ? review : null;
  return <div className="space-y-2 border-t border-cyan-900 pt-2" aria-label="Rölyef genişliği düzenleme">
    <p>Genişlik: {format.format(history.current)} model birimi. Gerçek dünya ölçeği değildir.</p>
    <label className="block">Rölyef için Türkçe ölçü komutu
      <input className="block w-full" type="text" value={command} maxLength={100}
        onChange={event => { setCommand(event.currentTarget.value); setReview(null); setInvalid(false); }} />
    </label>
    <p>Örnek: “Rölyefin genişliğini 2,5 model birimi yap”.</p>
    <button className="astral-pill" type="button" disabled={!command.trim()} onClick={() => {
      const proposed = previewReliefWidth(history, command);
      setReview(proposed); setInvalid(!proposed);
    }}>Genişliği önizle</button>
    {invalid && <p role="status">0,8–3,2 arasında, mevcut değerden farklı bir genişlik seç. Birim olarak “model birimi” kullan.</p>}
    {preview && <div>
      <ReliefWidthPreview proposal={preview} />
      <button className="astral-pill" type="button" onClick={() => { onApply(preview); setReview(null); setCommand(""); }}>
        Genişliği uygula
      </button>
      <button className="astral-pill" type="button" onClick={() => setReview(null)}>Vazgeç</button>
    </div>}
    <button className="astral-pill" type="button" disabled={!history.previous.length} onClick={() => {
      setReview(null); setInvalid(false); onUndo();
    }}>Genişliği geri al</button>
  </div>;
}
