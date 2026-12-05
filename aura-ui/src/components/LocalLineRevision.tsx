import { useState } from "react";
import {
  addLocalRevisionDraft, localRevisionBatchCopy, MAX_LOCAL_REVISION_DRAFTS, MAX_REVISION_FRAGMENT,
  previewLocalLineRevision, type LocalRevisionDraft,
} from "../documents/localLineRevision";

export default function LocalLineRevision({ lines, source }: {
  lines: readonly string[];
  source: { name: string; bytes: Uint8Array };
}) {
  const [line, setLine] = useState("1");
  const [search, setSearch] = useState("");
  const [replacement, setReplacement] = useState("");
  const [result, setResult] = useState<ReturnType<typeof previewLocalLineRevision> | null>(null);
  const [drafts, setDrafts] = useState<readonly LocalRevisionDraft[]>([]);
  const [error, setError] = useState("");
  const full = drafts.length >= MAX_LOCAL_REVISION_DRAFTS;
  const duplicate = !!result && !("problem" in result) && drafts.some(item => item.reviewed.line === result.line);

  function stageRevision() {
    if (!result || "problem" in result || full || duplicate) return;
    setDrafts(previous => addLocalRevisionDraft(previous, { line, search, replacement, reviewed: result }));
    setResult(null);
    setError("");
  }
  function downloadCopy() {
    if (!drafts.length) return;
    try {
      const copy = localRevisionBatchCopy(source.name, source.bytes, drafts);
      const url = URL.createObjectURL(new Blob([copy.bytes], { type: "text/plain;charset=utf-8" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = copy.name;
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Kopya oluşturulamadı.");
    }
  }

  return <details className="space-y-2">
    <summary className="cursor-pointer">Yerel satır değişikliğini önizle</summary>
    <p>En fazla iki farklı satırı ayrı ayrı önizleyip kopyaya ekle. Asıl dosya değişmez; taslak belge kapanınca silinir.</p>
    <label className="block">Kaynak satırı <input type="text" inputMode="numeric" maxLength={4} value={line}
      onChange={event => { setLine(event.currentTarget.value); setResult(null); setError(""); }} /></label>
    <label className="block">Aranan ifade <input type="text" maxLength={MAX_REVISION_FRAGMENT} value={search}
      onChange={event => { setSearch(event.currentTarget.value); setResult(null); setError(""); }} /></label>
    <label className="block">Yeni ifade (boşsa silme önizlemesi) <input type="text" maxLength={MAX_REVISION_FRAGMENT} value={replacement}
      onChange={event => { setReplacement(event.currentTarget.value); setResult(null); setError(""); }} /></label>
    <button className="astral-pill" type="button" onClick={() => { setError(""); setResult(previewLocalLineRevision(lines, line, search, replacement)); }}>Farkı göster</button>
    {result && ("problem" in result ? <p role="status">{result.problem}</p> : <section aria-label={"Satır " + result.line + " değişiklik taslağı"}>
      <h5>Önce</h5><pre className="whitespace-pre-wrap break-words">{result.before || "(boş satır)"}</pre>
      <h5>Öneri</h5><pre className="whitespace-pre-wrap break-words">{result.after || "(boş satır)"}</pre>
      <button className="astral-pill" type="button" disabled={full || duplicate} onClick={stageRevision}>Bu öneriyi kopyaya ekle</button>
      {duplicate && <p>Bu satır kopyada var. Yenilemek için önce eski öneriyi çıkar.</p>}
      {full && <p>Kopyaya en fazla iki satır eklenebilir.</p>}
    </section>)}
    {drafts.length > 0 && <section aria-label="Kopyaya eklenen satırlar" className="space-y-2">
      <h5>Kopyaya eklenen satırlar ({drafts.length}/{MAX_LOCAL_REVISION_DRAFTS})</h5>
      <ol className="space-y-2">{drafts.map(({ reviewed }) => <li key={reviewed.line} className="space-y-1">
        <p>Satır {reviewed.line}</p>
        <p>Önce</p><pre className="whitespace-pre-wrap break-words">{reviewed.before || "(boş satır)"}</pre>
        <p>Öneri</p><pre className="whitespace-pre-wrap break-words">{reviewed.after || "(boş satır)"}</pre>
        <button className="astral-pill" type="button" onClick={() => {
          setDrafts(previous => previous.filter(item => item.reviewed.line !== reviewed.line));
          setError("");
        }}>Satır {reviewed.line} önerisini çıkar</button>
      </li>)}</ol>
      <button className="astral-pill" type="button" onClick={downloadCopy}>Düzenlenmiş kopyayı indir</button>
      {error && <p role="alert">{error}</p>}
    </section>}
  </details>;
}
