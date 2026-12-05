import { useState } from "react";
import { MAX_REVISION_FRAGMENT, previewLocalLineRevision } from "../documents/localLineRevision";

export default function LocalLineRevision({ lines }: { lines: readonly string[] }) {
  const [line, setLine] = useState("1");
  const [search, setSearch] = useState("");
  const [replacement, setReplacement] = useState("");
  const [result, setResult] = useState<ReturnType<typeof previewLocalLineRevision> | null>(null);
  return <details className="space-y-2">
    <summary className="cursor-pointer">Yerel satır değişikliğini önizle</summary>
    <p>Tek satırda birebir eşleşmeyi gösterir. Dosyayı değiştirmez ve öneriyi kaydetmez.</p>
    <label className="block">Kaynak satırı <input type="text" inputMode="numeric" maxLength={4} value={line}
      onChange={event => { setLine(event.currentTarget.value); setResult(null); }} /></label>
    <label className="block">Aranan ifade <input type="text" maxLength={MAX_REVISION_FRAGMENT} value={search}
      onChange={event => { setSearch(event.currentTarget.value); setResult(null); }} /></label>
    <label className="block">Yeni ifade (boşsa silme önizlemesi) <input type="text" maxLength={MAX_REVISION_FRAGMENT} value={replacement}
      onChange={event => { setReplacement(event.currentTarget.value); setResult(null); }} /></label>
    <button className="astral-pill" type="button" onClick={() => setResult(previewLocalLineRevision(lines, line, search, replacement))}>Farkı göster</button>
    {result && ("problem" in result ? <p role="status">{result.problem}</p> : <section aria-label={"Satır " + result.line + " değişiklik taslağı"}>
      <h5>Önce</h5><pre className="whitespace-pre-wrap break-words">{result.before || "(boş satır)"}</pre>
      <h5>Öneri</h5><pre className="whitespace-pre-wrap break-words">{result.after || "(boş satır)"}</pre>
    </section>)}
  </details>;
}
