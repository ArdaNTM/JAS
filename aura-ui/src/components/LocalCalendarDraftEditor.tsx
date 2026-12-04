import { useState } from "react";
import { exportCalendarDraft, previewCalendarDraft, type LocalCalendarDraft } from "../calendar/localCalendarDraft";

const emptyDraft: LocalCalendarDraft = { title: "", start: "", end: "", allDay: false };

export default function LocalCalendarDraftEditor({ initial }: { initial?: LocalCalendarDraft }) {
  const [draft, setDraft] = useState(initial ?? emptyDraft);
  const [review, setReview] = useState<ReturnType<typeof previewCalendarDraft> | null>(null);
  const [notice, setNotice] = useState("");
  const inputType = draft.allDay ? "date" : "datetime-local";

  function change(values: Partial<LocalCalendarDraft>) {
    setDraft(current => ({ ...current, ...values }));
    setReview(null);
    setNotice("");
  }

  function preview() {
    try {
      setReview(previewCalendarDraft(draft));
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Taslak önizlenemedi.");
    }
  }

  function download() {
    if (!review) return;
    try {
      const content = exportCalendarDraft(draft, crypto.randomUUID(), Date.now());
      const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "aura-etkinlik-kopyasi.ics";
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setNotice("Takvim kopyası indirilemedi.");
    }
  }

  return <section aria-label="Yerel etkinlik taslağı" className="space-y-2 border-y border-cyan-900 py-2">
    <h4 className="font-medium">Yerel etkinlik taslağı</h4>
    <p className="text-sm text-slate-400">Kopya ayrı bir etkinliktir. Kaynak dosya ve takvim değişmez; davet gönderilmez.</p>
    <label className="block text-sm">Başlık
      <input className="ml-2" value={draft.title} maxLength={250} onChange={event => change({ title: event.currentTarget.value })} />
    </label>
    <label className="block text-sm">
      <input type="checkbox" className="mr-2" checked={draft.allDay} onChange={event => {
        const allDay = event.currentTarget.checked;
        const dateField = (value: string) => value ? value.slice(0, 10) + (allDay ? "" : "T00:00") : "";
        change({ allDay, start: dateField(draft.start), end: dateField(draft.end) });
      }} />Tüm gün
    </label>
    <label className="block text-sm">{draft.allDay ? "Başlangıç tarihi" : "Başlangıç (UTC)"}
      <input type={inputType} step={draft.allDay ? undefined : 1} className="ml-2" value={draft.start}
        onChange={event => change({ start: event.currentTarget.value })} />
    </label>
    <label className="block text-sm">{draft.allDay ? "Bitiş tarihi (hariç)" : "Bitiş (UTC)"}
      <input type={inputType} step={draft.allDay ? undefined : 1} className="ml-2" value={draft.end}
        onChange={event => change({ end: event.currentTarget.value })} />
    </label>
    <button className="astral-pill" type="button" onClick={preview}>Taslağı önizle</button>
    <button className="astral-pill ml-2" type="button" onClick={() => {
      setDraft(initial ?? emptyDraft); setReview(null); setNotice("");
    }}>{initial ? "Kopyadaki değişiklikleri geri al" : "Taslağı temizle"}</button>
    {notice && <p role="alert" className="text-amber-300">{notice}</p>}
    {review && <div className="space-y-2" aria-label="İndirilecek etkinlik">
      <p className="break-all"><bdi>{review.title}</bdi> · {review.start} → {review.end}</p>
      <button className="astral-pill" type="button" onClick={download}>Ayrı .ics dosyası indir</button>
    </div>}
  </section>;
}
