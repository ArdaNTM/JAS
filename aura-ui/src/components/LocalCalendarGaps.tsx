import { useState } from "react";
import { DRAFT_TIME_ZONES } from "../automation/localScheduleDraft";
import { localCalendarGaps } from "../calendar/localCalendarGaps";
import type { previewLocalCalendar } from "../calendar/localCalendarPreview";

export function LocalCalendarGapResults({ result }: { result: ReturnType<typeof localCalendarGaps> }) {
  const time = new Intl.DateTimeFormat("tr-TR", {
    timeZone: result.zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset",
  });
  const resultLine = result.status === "skipped" ? "Dosyada atlanan etkinlik var; boş aralık gösterilmiyor."
    : result.status === "freeBusy" ? "Dosyada ayrıca müsaitlik kaydı var. Bu kayıt okunamadığı için boş aralık gösterilmiyor."
    : result.status === "allDay" ? "Bu tarihte tüm gün etkinliği var; boş aralık gösterilmiyor."
    : result.total ? result.total + " aralık bulundu." : "Bu süreye uyan boş aralık bulunamadı.";
  return <section aria-label="Dosyaya göre boş aralıklar" className="space-y-2">
    <p>{result.date} · {result.zone} · En az {result.minimumMinutes} dakika
      {result.clockWindow && <> · Yalnız {result.clockWindow.start}–{result.clockWindow.end}</>}</p>
    <p role="status">{resultLine}</p>
    {result.gaps.length > 0 && <ol className="max-h-64 space-y-1 overflow-auto">
      {result.gaps.map(gap => <li key={gap.start}>
        <time dateTime={gap.start}>{time.format(Date.parse(gap.start))}</time>{" → "}
        <time dateTime={gap.end}>{gap.end === result.dayEnd ? "Gün sonu" : time.format(Date.parse(gap.end))}</time>
        {" · "}{gap.minutes} dakika
      </li>)}
    </ol>}
    {result.total > result.gaps.length && <p>İlk {result.gaps.length} aralık gösteriliyor.</p>}
  </section>;
}

export default function LocalCalendarGaps({ preview }: { preview: ReturnType<typeof previewLocalCalendar> }) {
  const [date, setDate] = useState("");
  const [zone, setZone] = useState("");
  const [minutes, setMinutes] = useState(30);
  const [hasHours, setHasHours] = useState(false);
  const [from, setFrom] = useState("09:00");
  const [until, setUntil] = useState("18:00");
  const [result, setResult] = useState<ReturnType<typeof localCalendarGaps> | null>(null);
  const [error, setError] = useState("");
  function clear() { setError(""); setResult(null); }
  return <section aria-label="Yerel takvimde aralık arama" className="space-y-2 border-y border-cyan-900 py-2">
    <h4 className="font-medium">Dosyada boş aralık ara</h4>
    <p className="text-xs text-slate-400">
      Yalnızca açtığın .ics dosyası incelenir. Başka takvimler ve canlı müsaitlik kontrol edilmez. Etkinlik oluşturulmaz.
    </p>
    <label className="block text-sm">Aranacak tarih
      <input className="ml-2" type="date" min="2000-01-01" max="2099-12-31" value={date}
        onChange={event => { setDate(event.currentTarget.value); clear(); }} />
    </label>
    <label className="block text-sm">Aramanın saat dilimi
      <select className="ml-2" value={zone} onChange={event => { setZone(event.currentTarget.value); clear(); }}>
        <option value="">Saat dilimi seç</option>
        {DRAFT_TIME_ZONES.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <label className="block text-sm">En kısa aralık
      <select className="ml-2" value={minutes} onChange={event => { setMinutes(Number(event.currentTarget.value)); clear(); }}>
        {[15, 30, 45, 60, 90, 120, 180, 240].map(item => <option key={item} value={item}>{item} dakika</option>)}
      </select>
    </label>
    <label className="block text-sm">
      <input type="checkbox" className="mr-2" checked={hasHours} onChange={event => {
        setHasHours(event.currentTarget.checked); clear();
      }} /> Yalnız belirli saatler arasında ara
    </label>
    {hasHours && <fieldset className="flex flex-wrap gap-2">
      <legend className="text-sm">Aynı gün içindeki arama saatleri</legend>
      <label className="block">Başlangıç
        <input type="time" className="ml-2" value={from} onChange={event => { setFrom(event.currentTarget.value); clear(); }} />
      </label>
      <label className="block">Bitiş
        <input type="time" className="ml-2" value={until} onChange={event => { setUntil(event.currentTarget.value); clear(); }} />
      </label>
    </fieldset>}
    <button className="astral-pill" type="button" disabled={!date || !zone || (hasHours && (!from || !until))} onClick={() => {
      clear();
      try { setResult(localCalendarGaps(preview, date, zone, minutes, hasHours ? { start: from, end: until } : undefined)); }
      catch (reason) { setError(reason instanceof Error ? reason.message : "Aralıklar hesaplanamadı."); }
    }}>Boş aralıkları göster</button>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {result && <LocalCalendarGapResults result={result} />}
  </section>;
}
