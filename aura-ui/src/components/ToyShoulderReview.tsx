import { useEffect, useState } from "react";
import type { ToyRobotHistory } from "./toyRobotDesign";
import { previewShoulderWidth, SHOULDER_SOCKETS, type ShoulderReview } from "./toyShoulderAssembly";

const width = (hundredths: number) => (hundredths / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 });

export default function ToyShoulderReview({ history, busy, onApply, onStep }: {
  history: ToyRobotHistory;
  busy: boolean;
  onApply: (review: ShoulderReview) => void;
  onStep: (direction: "undo" | "redo") => void;
}) {
  const [input, setInput] = useState("");
  const [review, setReview] = useState<ShoulderReview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setReview(null);
    setError("");
  }, [history, busy]);
  const active = !busy && review?.origin === history ? review : null;

  return <details>
    <summary>Omuz bağlantılarını düzenle</summary>
    <form onSubmit={event => {
      event.preventDefault();
      if (busy) return;
      const next = previewShoulderWidth(history, input);
      setReview(next);
      setError(next ? "" : "0,90 ile 1,50 arasında en çok iki ondalık basamaklı bir değer yaz.");
    }}>
      <label>Omuzlar arası uzaklık (model birimi)
        <input type="text" maxLength={48} value={input} disabled={busy} placeholder="Örnek: 1,24"
          onChange={event => { setInput(event.target.value); setReview(null); setError(""); }} />
      </label>
      <button type="submit" disabled={busy || !input.trim()}>Yerleşimi önizle</button>
    </form>
    {error && <p role="status">{error}</p>}
    {active && <div>
      <p role="status">Omuzlar arası uzaklık: {width(active.before)} → {width(active.after)} model birimi. Kol açıları değişmez.</p>
      <ul>{SHOULDER_SOCKETS.map(socket => <li key={socket.id}>{socket.label}: gövde merkezinden {width(active.after / 2)} model birimi.</li>)}</ul>
      <button type="button" disabled={active.before === active.after} onClick={() => {
        setReview(null);
        onApply(active);
      }}>Bu yerleşimi uygula</button>
      <button type="button" onClick={() => setReview(null)}>Önizlemeyi kapat</button>
    </div>}
    <button type="button" disabled={busy || !history.past.length} onClick={() => onStep("undo")}>Son robot değişikliğini geri al</button>
    <button type="button" disabled={busy || !history.future.length} onClick={() => onStep("redo")}>Robot değişikliğini yinele</button>
  </details>;
}
