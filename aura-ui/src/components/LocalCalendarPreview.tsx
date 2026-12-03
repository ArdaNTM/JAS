import { useEffect, useRef, useState } from "react";
import { canPreviewCalendar, previewLocalCalendar } from "../calendar/localCalendarPreview";

export default function LocalCalendarPreview() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ReturnType<typeof previewLocalCalendar> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const readId = useRef(0);
  useEffect(() => () => { readId.current++; }, []);

  function select(next: File | null) {
    readId.current++;
    setFile(next);
    setResult(null);
    setBusy(false);
    setError(next && !canPreviewCalendar(next.name, next.size) ? "256 KiB veya daha küçük bir .ics dosyası seç." : "");
  }

  async function openCalendar() {
    if (!file || !canPreviewCalendar(file.name, file.size) || busy) return;
    const id = ++readId.current;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (id === readId.current) setResult(previewLocalCalendar(bytes));
    } catch (reason) {
      if (id === readId.current) setError(reason instanceof Error ? reason.message : "Takvim okunamadı.");
    } finally {
      if (id === readId.current) setBusy(false);
    }
  }

  return <section aria-label="Yerel takvim önizlemesi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Yerel takvim önizlemesi</h3>
    <p className="text-sm text-slate-400">
      Bir .ics dosyasındaki tek seferlik UTC veya tüm gün etkinliklerini gösterir. Hesap bağlamaz, davet işlemez, değişiklik kaydetmez.
    </p>
    <label className="block text-sm">Takvim dosyası
      <input type="file" accept=".ics,text/calendar" className="ml-2" ref={input}
        onChange={event => select(event.currentTarget.files?.[0] ?? null)} />
    </label>
    <button className="astral-pill" type="button" disabled={!file || !canPreviewCalendar(file.name, file.size) || busy}
      onClick={() => void openCalendar()}>{busy ? "Okunuyor…" : "Takvimi yerelde aç"}</button>
    {file && <button className="astral-pill ml-2" type="button" onClick={() => {
      if (input.current) input.current.value = "";
      select(null);
    }}>Temizle</button>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {result && <div className="space-y-2">
      <p role="status">{result.events.length} etkinlik gösteriliyor.</p>
      {result.skipped > 0 && <p className="text-sm text-amber-300">
        {result.skipped} etkinlik atlandı: yineleme, desteklenmeyen saat, eksik bilgi, iptal veya yinelenen kimlik.
      </p>}
      <ol className="max-h-64 space-y-2 overflow-auto text-sm">
        {result.events.map(event => <li key={event.line} className="break-all">
          <div className="font-medium"><bdi>{event.title}</bdi></div>
          <time dateTime={event.start}>{event.start.replace("T", " ")}</time>{" → "}
          <time dateTime={event.end}>{event.end.replace("T", " ")}</time>
          {" "}{event.allDay ? "(Tüm gün, bitiş tarihi hariç)" : "(UTC)"} · Dosya satırı {event.line}
        </li>)}
      </ol>
    </div>}
  </section>;
}
