import { useEffect, useRef, useState } from "react";
import { canPreviewCalendar, compareLocalCalendarFiles } from "../calendar/localCalendarPreview";

type Result = ReturnType<typeof compareLocalCalendarFiles>;

export default function LocalCalendarCompare() {
  const [files, setFiles] = useState<[File | null, File | null]>([null, null]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const firstInput = useRef<HTMLInputElement>(null);
  const secondInput = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  useEffect(() => () => { revision.current++; }, []);

  function resetResult() {
    revision.current++;
    setBusy(false);
    setResult(null);
    setError("");
  }

  function select(index: 0 | 1, next: File | null) {
    resetResult();
    setFiles(previous => index === 0 ? [next, previous[1]] : [previous[0], next]);
  }

  const [first, second] = files;
  const accepted = files.map(file => file !== null && canPreviewCalendar(file.name, file.size));
  async function compare() {
    if (!first || !second || !accepted.every(Boolean) || busy) return;
    const token = ++revision.current;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const [left, right] = await Promise.all([first.arrayBuffer(), second.arrayBuffer()]);
      if (token !== revision.current) return;
      setResult(compareLocalCalendarFiles(new Uint8Array(left), new Uint8Array(right)));
    } catch (reason) {
      if (token === revision.current) setError(reason instanceof Error ? reason.message : "Takvimler okunamadı.");
    } finally {
      if (token === revision.current) setBusy(false);
    }
  }

  return <section aria-label="İki yerel takvimi karşılaştır" className="space-y-2 border-t border-cyan-900 pt-2">
    <p className="text-sm text-slate-400">
      İki .ics dosyası seç. Karşılaştırma yalnızca tek seferlik UTC etkinliklerini kapsar;
      dosyalar yerelde kalır, hesaplar açılmaz ve davet gönderilmez.
    </p>
    {([0, 1] as const).map(index => <label key={index} className="block text-sm">
      Takvim dosyası {index + 1}
      <input type="file" accept=".ics,text/calendar" className="ml-2 max-w-full"
        ref={index === 0 ? firstInput : secondInput}
        onChange={event => select(index, event.currentTarget.files?.[0] ?? null)} />
      {files[index] && !accepted[index] && <span className="block text-amber-300">256 KiB veya daha küçük bir .ics dosyası seç.</span>}
    </label>)}
    <button className="astral-pill" type="button" disabled={!accepted.every(Boolean) || busy}
      onClick={() => void compare()}>{busy ? "Karşılaştırılıyor…" : "UTC çakışmalarını karşılaştır"}</button>
    {(first || second) && <button className="astral-pill ml-2" type="button" onClick={() => {
      if (firstInput.current) firstInput.current.value = "";
      if (secondInput.current) secondInput.current.value = "";
      resetResult();
      setFiles([null, null]);
    }}>İki dosyayı temizle</button>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {result && <div className="space-y-2">
      <p role="status">{result.timed.includes(0)
        ? "En az bir dosyada karşılaştırılabilir saatli etkinlik yok."
        : `${result.total} UTC çakışma çifti bulundu.`}</p>
      <p className="text-xs text-slate-400">
        Dosya 1: {result.timed[0]} saatli, {result.excludedAllDay[0]} tüm gün, {result.skipped[0]} ayrıştırılamayan/atlanan.
        {" "}Dosya 2: {result.timed[1]} saatli, {result.excludedAllDay[1]} tüm gün, {result.skipped[1]} ayrıştırılamayan/atlanan.
        {" "}Tüm gün ve atlanan etkinlikler karşılaştırılmadı. Sonuç canlı müsaitlik bilgisi değildir.
      </p>
      {(result.matchingTimes > 0 || result.differingTimes > 0) && <p className="text-sm">
        İki dosyada da bulunan etkinlik: {result.matchingTimes} aynı saatli kopya, {result.differingTimes} farklı saatli kayıt.
        {" "}Bir etkinlik kendi kaydıyla çakışma olarak sayılmaz.
        {result.differingTimes > 0 && " Farklı saatli kayıtları kaynağından doğrula."}
      </p>}
      {result.total > result.pairs.length && <p className="text-xs">İlk {result.pairs.length} çift gösteriliyor.</p>}
      {result.pairs.length > 0 && <ol className="max-h-64 space-y-2 overflow-auto text-sm">
        {result.pairs.map(({ first: left, second: right, start, end }) =>
          <li key={`${left.line}:${right.line}`} className="break-all">
            <div>Dosya 1 · satır {left.line}: <bdi>{left.title}</bdi></div>
            <div>Dosya 2 · satır {right.line}: <bdi>{right.title}</bdi></div>
            <time dateTime={start}>{start.replace("T", " ")}</time>{" → "}
            <time dateTime={end}>{end.replace("T", " ")}</time>
          </li>)}
      </ol>}
    </div>}
  </section>;
}
