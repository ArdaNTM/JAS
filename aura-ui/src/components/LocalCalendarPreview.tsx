import { useEffect, useRef, useState } from "react";
import { DRAFT_TIME_ZONES } from "../automation/localScheduleDraft";
import { localDateBriefing, localDayBriefing } from "../calendar/localDayBriefing";
import { copyCalendarEvent, type LocalCalendarDraft } from "../calendar/localCalendarDraft";
import LocalCalendarDraftEditor from "./LocalCalendarDraftEditor";
import { canPreviewCalendar, findLocalCalendarOverlaps, previewLocalCalendar } from "../calendar/localCalendarPreview";

function durationText(seconds: number) {
  const values = [[Math.floor(seconds / 3600), "saat"],
    [Math.floor(seconds % 3600 / 60), "dakika"], [seconds % 60, "saniye"]] as const;
  return values.filter(([value]) => value > 0).map(([value, unit]) => `${value} ${unit}`).join(" ") || "0 dakika";
}

export default function LocalCalendarPreview() {
  const [zone, setZone] = useState<string>(() => {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return DRAFT_TIME_ZONES.some(candidate => candidate === local) ? local : "";
  });
  const [date, setDate] = useState("");
  const [briefing, setBriefing] = useState<ReturnType<typeof localDayBriefing> | null>(null);
  const [briefingError, setBriefingError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [draftSeed, setDraftSeed] = useState<{ revision: number; initial: LocalCalendarDraft | undefined }>({ revision: 0, initial: undefined });
  const [result, setResult] = useState<ReturnType<typeof previewLocalCalendar> | null>(null);
  const [overlaps, setOverlaps] = useState<ReturnType<typeof findLocalCalendarOverlaps> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const readId = useRef(0);
  const briefingRevision = useRef(0);
  const shownRead = readId.current, shownBriefing = briefingRevision.current;
  useEffect(() => () => { readId.current++; }, []);

  function select(next: File | null) {
    readId.current++;
    setFile(next);
    setDraftSeed(previous => ({ revision: previous.revision + 1, initial: undefined }));
    setResult(null);
    setOverlaps(null);
    setDate("");
    setBriefing(null);
    setBriefingError("");
    setBusy(false);
    setError(next && !canPreviewCalendar(next.name, next.size) ? "256 KiB veya daha küçük bir .ics dosyası seç." : "");
  }

  async function openCalendar() {
    if (readId.current !== shownRead || !file || !canPreviewCalendar(file.name, file.size) || busy) return;
    const id = ++readId.current;
    setBusy(true);
    setResult(null);
    setOverlaps(null);
    setBriefing(null);
    setBriefingError("");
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

  function showDayBriefing(explicitDate?: string) {
    if (!result || readId.current !== shownRead || briefingRevision.current !== shownBriefing) return;
    try {
      setBriefing(explicitDate === undefined
        ? localDayBriefing(result.events, Date.now(), zone)
        : localDateBriefing(result.events, explicitDate, zone));
      setBriefingError("");
    } catch (reason) {
      setBriefing(null);
      setBriefingError(reason instanceof Error ? reason.message : "Günlük özet hazırlanamadı.");
    }
  }

  function showTime(instant: string) {
    if (!briefing) return "";
    return new Intl.DateTimeFormat("tr-TR", {
      timeZone: briefing.zone, hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset", hourCycle: "h23",
    }).format(Date.parse(instant));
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
    <LocalCalendarDraftEditor key={draftSeed.revision} initial={draftSeed.initial} />
    {result && <div className="space-y-2">
      <p role="status">{result.events.length} etkinlik gösteriliyor.</p>
      {result.skipped > 0 && <p className="text-sm text-amber-300">
        {result.skipped} etkinlik atlandı: yineleme, desteklenmeyen saat, eksik bilgi, iptal veya yinelenen kimlik.
      </p>}
      <div className="space-y-2 border-y border-cyan-900 py-2">
        <label className="block text-sm">Günlük özetin saat dilimi
          <select className="ml-2" value={zone} onChange={event => {
            briefingRevision.current++;
            setZone(event.currentTarget.value);
            setBriefing(null);
            setBriefingError("");
          }}>
            <option value="">Saat dilimi seç</option>
            {DRAFT_TIME_ZONES.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <button className="astral-pill" type="button" disabled={!zone} onClick={() => showDayBriefing()}>Bugünün özetini göster</button>
        <label className="block text-sm">İncelenecek yerel tarih
          <input type="date" className="ml-2" value={date} min="2000-01-01" max="2098-12-31"
            onChange={event => {
              briefingRevision.current++;
              setDate(event.currentTarget.value);
              setBriefing(null);
              setBriefingError("");
            }} />
        </label>
        <button className="astral-pill" type="button" disabled={!zone || !date}
          onClick={() => showDayBriefing(date)}>Seçilen günün özetini göster</button>
        {briefingError && <p role="alert" className="text-amber-300">{briefingError}</p>}
        {briefing && <section aria-label="Yerel günlük takvim özeti" className="space-y-2">
          <h4 className="font-medium">Günlük özet · <time dateTime={briefing.date}>{briefing.date}</time> · {briefing.zone}</h4>
          <p role="status">{briefing.timedCount} saatli etkinlik · {briefing.allDayCount} tüm gün · {briefing.conflicts.total} saat çakışması</p>
          <p className="text-xs text-slate-400">
            Yalnızca açtığın dosya ve seçilen gün. Tüm gün etkinlikleri saat çakışması sayılmaz.
            {result.skipped > 0 && ` Dosyada desteklenmediği için atlanan ${result.skipped} etkinlik bu özete dahil değil.`}
          </p>
          <p>Dosyadaki net etkinlik süresi: {durationText(briefing.occupiedSeconds)}. Çakışan süreler bir kez sayılır.</p>
          <details>
            <summary>Dosyada saatli etkinlik olmayan aralıklar ({briefing.gapCount})</summary>
            <p className="text-xs text-slate-400">
              En az 30 dakika. Bu aralıklar canlı müsaitlik değildir; tüm gün, atlanan ve başka takvimlerdeki etkinlikler dahil değildir.
            </p>
            {briefing.gapCount > briefing.gaps.length && <p>İlk {briefing.gaps.length} aralık gösteriliyor.</p>}
            {briefing.gaps.length === 0 ? <p>Bu ölçüte uyan aralık bulunamadı.</p> :
              <ol className="max-h-48 space-y-1 overflow-auto">
                {briefing.gaps.map(({ start, end, durationSeconds }) => <li key={start}>
                  {start === briefing.dayStart ? "Gün başlangıcı" : <time dateTime={start}>{showTime(start)}</time>}
                  {" → "}{end === briefing.dayEnd ? "Gün sonu" : <time dateTime={end}>{showTime(end)}</time>}
                  {" · "}{durationText(durationSeconds)}
                </li>)}
              </ol>}
          </details>
          {briefing.timedCount + briefing.allDayCount === 0 && <p>Bu tarih için okunabilir etkinlik bulunamadı.</p>}
          {briefing.allDay.length > 0 && <ul aria-label="Tüm gün" className="space-y-1">
            {briefing.allDay.map(event => <li key={event.line} className="break-all">
              Tüm gün: <bdi>{event.title}</bdi> · Dosya satırı {event.line}
            </li>)}
          </ul>}
          {briefing.timed.length > 0 && <ol aria-label="Saatli etkinlikler" className="max-h-64 space-y-1 overflow-auto">
            {briefing.timed.map(event => <li key={event.line} className="break-all">
              {event.startedEarlier ? "Önceki günden devam" : <time dateTime={event.start}>{showTime(event.start)}</time>}
              {" → "}
              {event.end === briefing.dayEnd ? (event.endsLater ? "Sonraki güne devam" : "Gün sonu")
                : <time dateTime={event.end}>{showTime(event.end)}</time>}
              {" · "}<bdi>{event.title}</bdi> · Dosya satırı {event.line}
            </li>)}
          </ol>}
          {briefing.timedCount > briefing.timed.length || briefing.allDayCount > briefing.allDay.length
            ? <p className="text-xs text-slate-400">Her grupta en fazla 30 etkinlik listelenir; sayılar tüm etkinlikleri kapsar.</p> : null}
          {briefing.conflicts.total > 0 && <details>
            <summary>Saat çakışmalarını göster</summary>
            {briefing.conflicts.total > briefing.conflicts.pairs.length && <p className="text-xs text-slate-400">
              İlk {briefing.conflicts.pairs.length} çift gösteriliyor.
            </p>}
            <ul className="max-h-64 space-y-1 overflow-auto">
              {briefing.conflicts.pairs.map(({ first, second, start, end }) => <li key={`${first.line}:${second.line}`} className="break-all">
                <time dateTime={start}>{showTime(start)}</time>{" → "}{end === briefing.dayEnd ? "Gün sonu" : <time dateTime={end}>{showTime(end)}</time>}
                {" · "}<bdi>{first.title}</bdi> (satır {first.line}) + <bdi>{second.title}</bdi> (satır {second.line})
              </li>)}
            </ul>
          </details>}
        </section>}
      </div>
      <ol className="max-h-64 space-y-2 overflow-auto text-sm">
        {result.events.map(event => <li key={event.line} className="break-all">
          <div className="font-medium"><bdi>{event.title}</bdi></div>
          <time dateTime={event.start}>{event.start.replace("T", " ")}</time>{" → "}
          <time dateTime={event.end}>{event.end.replace("T", " ")}</time>
          {" "}{event.allDay ? "(Tüm gün, bitiş tarihi hariç)" : "(UTC)"} · Dosya satırı {event.line}
          <div><button className="astral-pill" type="button"
            onClick={() => setDraftSeed(previous => ({ revision: previous.revision + 1, initial: copyCalendarEvent(event) }))}>
            Yeni taslağa kopyala
          </button></div>
        </li>)}
      </ol>
      {result.events.some(event => !event.allDay) && <button className="astral-pill" type="button"
        onClick={() => setOverlaps(findLocalCalendarOverlaps(result.events))}>
        Saat çakışmalarını önizle
      </button>}
      {overlaps && <div className="space-y-2 border-t border-cyan-900 pt-2" aria-label="Yerel saat çakışmaları">
        <p role="status">{overlaps.total} etkinlik çifti çakışıyor (UTC).</p>
        <p className="text-xs text-slate-400">
          Yalnızca dosyadaki saatli etkinlikler karşılaştırıldı; canlı müsaitlik kontrolü değildir.
          {overlaps.excludedAllDay > 0 && ` Tüm gün etkinlikleri dahil edilmedi: ${overlaps.excludedAllDay}.`}
          {result.skipped > 0 && ` Önizlemenin atladığı etkinlikler dahil edilmedi: ${result.skipped}.`}
          {overlaps.total > overlaps.pairs.length && ` İlk ${overlaps.pairs.length} çift gösteriliyor.`}
        </p>
        <ol className="max-h-64 space-y-2 overflow-auto text-sm">
          {overlaps.pairs.map(({ first, second, start, end }) => <li key={`${first.line}:${second.line}`} className="break-all">
            <div><bdi>{first.title}</bdi> (satır {first.line}) + <bdi>{second.title}</bdi> (satır {second.line})</div>
            <time dateTime={start}>{start.replace("T", " ")}</time>{" → "}
            <time dateTime={end}>{end.replace("T", " ")}</time>
          </li>)}
        </ol>
      </div>}
    </div>}
  </section>;
}
