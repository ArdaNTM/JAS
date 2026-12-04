import { useState } from "react";
import { previewTranscriptTasks } from "../notes/localTaskPreview";

const withoutControls = (value: string) => value.replace(/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

export default function TranscriptTaskReview({ text }: { text: string }) {
  const [result, setResult] = useState<ReturnType<typeof previewTranscriptTasks> | null>(null);
  const [excluded, setExcluded] = useState<readonly number[]>([]);
  const [error, setError] = useState("");
  const draft = result?.tasks.filter(task => !task.shortened && !excluded.includes(task.line))
    .map(task => withoutControls(task.text).trim())
    .filter(Boolean)
    .map(task => "- [ ] " + task).join("\n") ?? "";

  function review() {
    setExcluded([]);
    setError("");
    try { setResult(previewTranscriptTasks(text)); }
    catch (reason) { setResult(null); setError(reason instanceof Error ? reason.message : "Metin incelenemedi."); }
  }

  return <section aria-label="Konuşma metninden yerel görev taslağı" className="space-y-2 border-t border-cyan-900 pt-2">
    <p className="text-sm">“Görev ekle: raporu kontrol et” veya “Yapılacak: notları oku” gibi açık işaretleri ara.
      Taslak metin burada kalır; görev kaydedilmez veya çalıştırılmaz.</p>
    <button className="astral-pill" type="button" disabled={!text.trim()} onClick={review}>Metinde görevleri incele</button>
    {(result || error) && <button className="astral-pill" type="button" onClick={() => {
      setExcluded([]); setResult(null); setError("");
    }}>Görev taslağını temizle</button>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {result && <>
      <p role="status">{result.total} açık görev ifadesi bulundu.
        {result.tasks.length < result.total && ` İlk ${result.tasks.length} ifade gösteriliyor.`}</p>
      <ul className="max-h-60 space-y-1 overflow-auto break-words">
        {result.tasks.map(task => <li key={task.line}><label>
          <input type="checkbox" className="mr-2" disabled={task.shortened}
            checked={!task.shortened && !excluded.includes(task.line)}
            onChange={event => {
              const checked = event.currentTarget.checked;
              setExcluded(old => checked ? old.filter(line => line !== task.line) : [...old, task.line]);
            }} />
          <bdi>{task.text}{task.shortened && "…"}</bdi> · Metin satırı {task.line}
          {task.shortened && " (uzun olduğu için taslağa eklenmedi)"}
        </label></li>)}
      </ul>
      {draft && <label className="block text-sm">Seçili görevlerin Markdown taslağı (kendin kopyalayabilirsin)
        <textarea className="mt-1 block w-full" rows={4} readOnly value={draft} />
      </label>}
    </>}
  </section>;
}
