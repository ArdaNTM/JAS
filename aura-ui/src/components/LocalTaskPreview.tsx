import { useState } from "react";
import TranscriptTaskReview from "./TranscriptTaskReview";
import { EXAMPLE_TASK_NOTE, NOTE_INPUT_LIMIT, previewNoteTasks } from "../notes/localTaskPreview";

export default function LocalTaskPreview() {
  const [note, setNote] = useState("");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<ReturnType<typeof previewNoteTasks> | null>(null);
  const [error, setError] = useState("");
  function edit(value: string) {
    setNote(value);
    setRevision(old => old + 1);
    setResult(null);
    setError("");
  }
  function inspect() {
    setError("");
    try { setResult(previewNoteTasks(note)); }
    catch (reason) {
      setResult(null);
      setError(reason instanceof Error ? reason.message : "Not önizlenemedi.");
    }
  }
  return <section aria-label="Nottan görev önizlemesi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Nottan görev önizlemesi</h3>
    <p className="text-sm text-slate-400">
      Yapıştırdığın metindeki açık Markdown kutularını gösterir (ör. <code>- [ ] Bir görev</code>).
      Aşağıdaki görev incelemesi konuşma notundaki açık görev ifadelerini de bulur. Hiçbir şey kaydetmez.
    </p>
    <label className="block text-sm">Markdown notu veya konuşma metni
      <textarea className="mt-1 block w-full" rows={6} value={note} maxLength={NOTE_INPUT_LIMIT} spellCheck={false}
        onChange={event => edit(event.currentTarget.value)} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button className="astral-pill" type="button" disabled={!!note} onClick={() => edit(EXAMPLE_TASK_NOTE)}>Örnek notu yükle</button>
      <button className="astral-pill" type="button" disabled={!note.trim()} onClick={inspect}>Açık görevleri önizle</button>
      {note && <button className="astral-pill" type="button" onClick={() => edit("")}>Temizle</button>}
    </div>
    {note.trim() && <TranscriptTaskReview key={revision} text={note} />}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {result && <div>
      <p role="status" className="text-sm">{result.total} açık görev bulundu.
        {result.tasks.length < result.total && ` İlk ${result.tasks.length} görev gösteriliyor.`}
      </p>
      <ol className="mt-2 max-h-60 list-decimal space-y-1 overflow-auto break-words pl-5 text-sm">
        {result.tasks.map(task => <li key={task.line}><bdi>{task.text}{task.shortened && "…"}</bdi> (satır {task.line})</li>)}
      </ol>
    </div>}
  </section>;
}
