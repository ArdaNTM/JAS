import LocalStoryProjectPassage from "./LocalStoryProjectPassage";
import { useEffect, useRef, useState } from "react";
import { inspectStudioDelivery, type CheckedProjectManifest, type CheckedStoryProject } from "../spatial/storyProjectPackages";

export default function LocalStoryProjectDelivery({ proof, manifests }: {
  proof: CheckedStoryProject;
  manifests: ReadonlyMap<number,CheckedProjectManifest>;
}) {
  const [basis, setBasis] = useState<File | null>(null);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [expected, setExpected] = useState("");
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof inspectStudioDelivery>> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);

  function clear() {
    epoch.current++;
    setSummary(null);
    setError("");
    setBusy(false);
  }
  useEffect(() => () => { epoch.current++; }, []);

  async function check() {
    if (!basis || !receipt) return;
    clear();
    const ticket = epoch.current;
    setBusy(true);
    try {
      const result = await inspectStudioDelivery(basis,receipt,proof,manifests);
      if (ticket !== epoch.current) return;
      if (expected.trim() && expected.trim() !== result.receiptSha) {
        setError("Godot’un verdiği teslim izi seçilen makbuzla eşleşmiyor.");
        return;
      }
      setSummary(result);
    } catch (reason) {
      if (ticket === epoch.current) {
        setError(reason instanceof Error ? reason.message : "Godot teslim makbuzu okunamadı.");
      }
    } finally { if (ticket === epoch.current) setBusy(false); }
  }

  return <section aria-label="Godot teslim makbuzunu incele">
    <h5>Godot teslimini karşılaştır</h5>
    <p>Aktarım tamamlandıysa, oluşan iki JSON dosyasını seç. Bu inceleme Godot'u açmaz ve sahne dosyalarını okumaz.</p>
    <label className="aura-stage-field">Godot aktarım dayanağı
      <input type="file" accept=".json,application/json" onChange={event => {
        clear(); setBasis(event.currentTarget.files?.[0] ?? null);
      }} />
    </label>
    <label className="aura-stage-field">Godot teslim makbuzu
      <input type="file" accept=".json,application/json" onChange={event => {
        clear(); setReceipt(event.currentTarget.files?.[0] ?? null);
      }} />
    </label>
    <label className="aura-stage-field">Aktarımdan kaydettiğin teslim izi (isteğe bağlı)
      <input type="text" maxLength={70} value={expected} onChange={event => { clear(); setExpected(event.currentTarget.value); }} />
    </label>
    <button className="astral-pill" type="button" disabled={!basis || !receipt || busy}
      onClick={() => void check()}>Godot makbuzu ile dayanağı karşılaştır</button>
    {error && <p role="alert">{error}</p>}
    {summary && <div>
      <p role="status">{summary.actors} karakter, {summary.scenes} mekân dilimi ve {summary.files} dosya kaydı eşleşiyor.</p>
      <p>Aktarımdaki asıl Godot dosyalarını çevrimdışı doğrulamak için
        <code> --dogrula PROJE --teslim-onayi {summary.receiptSha}</code> kullan.</p>
      {!expected.trim() && <p>İzi aktarımda kaydettiğin değerle karşılaştırmadan orijinal makbuz onaylanmış sayılmaz.</p>}
      {proof.batches.length>1&&expected.trim()===summary.receiptSha&&
        <LocalStoryProjectPassage key={summary.receiptSha} proof={proof} workspaceSha={summary.receiptSha} />}
    </div>}
  </section>;
}
