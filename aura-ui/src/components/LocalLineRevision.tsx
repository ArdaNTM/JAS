import { useState } from "react";
import { localRevisionCopy, MAX_REVISION_FRAGMENT, previewLocalLineRevision } from "../documents/localLineRevision";

export default function LocalLineRevision({ lines, source }: {
  lines: readonly string[];
  source: { name: string; bytes: Uint8Array };
}) {
  const [line, setLine] = useState("1");
  const [search, setSearch] = useState("");
  const [replacement, setReplacement] = useState("");
  const [result, setResult] = useState<ReturnType<typeof previewLocalLineRevision> | null>(null);
  const [error, setError] = useState("");
  function downloadCopy() {
    if (!result || "problem" in result) return;
    try {
      const copy = localRevisionCopy(source.name, source.bytes, line, search, replacement, result);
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
    <p>Tek satırda birebir eşleşmeyi gösterir. Asıl dosya değişmez. İstersen öneriyi ayrı bir dosya olarak indirebilirsin.</p>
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
      <button className="astral-pill" type="button" onClick={downloadCopy}>Düzenlenmiş kopyayı indir</button>
      {error && <p role="alert">{error}</p>}
    </section>)}
  </details>;
}
