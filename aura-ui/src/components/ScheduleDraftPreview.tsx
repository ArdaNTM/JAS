import { useState } from "react";
import { DRAFT_TIME_ZONES, previewScheduleDraft, type DraftFrequency, type DraftJob } from "../automation/localScheduleDraft";

const days = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

export default function ScheduleDraftPreview() {
  const [job, setJob] = useState<DraftJob>("daily-summary");
  const [frequency, setFrequency] = useState<DraftFrequency>("daily");
  const [zone, setZone] = useState("");
  const [time, setTime] = useState("08:30");
  const [weekday, setWeekday] = useState(1);
  const [result, setResult] = useState<ReturnType<typeof previewScheduleDraft> | null>(null);
  const [error, setError] = useState("");
  const reset = () => { setResult(null); setError(""); };

  function show() {
    reset();
    try {
      setResult(previewScheduleDraft({ job, frequency, zone, time, weekday }, Date.now()));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Önizleme oluşturulamadı.");
    }
  }

  return <section aria-label="Zaman kuralı taslağı" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Zaman kuralı taslağı</h3>
    <p className="text-sm text-slate-400">
      Örneğin “Her sabah 08:30’da günlük özeti oku.” Burada yalnızca tarihleri görürsün; AURA bir görev kurmaz, kayıt tutmaz veya çalıştırmaz.
    </p>
    <label className="block text-sm">Kural örneği
      <select className="ml-2" value={job}
        onChange={event => { setJob(event.currentTarget.value === "disk-reminder" ? "disk-reminder" : "daily-summary"); reset(); }}>
        <option value="daily-summary">Günlük özet</option>
        <option value="disk-reminder">Disk alanını kontrol etme hatırlatıcısı</option>
      </select>
    </label>
    <label className="block text-sm">Tekrar
      <select className="ml-2" value={frequency} onChange={event => {
        const value = event.currentTarget.value;
        setFrequency(value === "weekdays" || value === "weekly" ? value : "daily"); reset();
      }}>
        <option value="daily">Her gün</option><option value="weekdays">Hafta içi</option><option value="weekly">Her hafta</option>
      </select>
    </label>
    {frequency === "weekly" && <label className="block text-sm">Haftanın günü
      <select className="ml-2" value={weekday}
        onChange={event => { setWeekday(Number(event.currentTarget.value)); reset(); }}>
        {days.map((label, index) => <option key={label} value={index}>{label}</option>)}
      </select>
    </label>}
    <label className="block text-sm">Yerel saat
      <input className="ml-2" type="time" value={time} onChange={event => { setTime(event.currentTarget.value); reset(); }} />
    </label>
    <label className="block text-sm">Saat dilimi
      <select className="ml-2" value={zone} onChange={event => { setZone(event.currentTarget.value); reset(); }}>
        <option value="">Saat dilimi seç</option>
        {DRAFT_TIME_ZONES.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <button className="astral-pill" type="button" onClick={show}>Tarihleri önizle</button>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {result && <div className="space-y-2" aria-label="Hesaplanan tarihler">
      <p className="text-xs text-cyan-300">Önizleme · Etkin değil · {result.zone}</p>
      <ol className="space-y-1">
        {result.dates.map(item => <li key={item.atUtc}>
          <time dateTime={item.atUtc}>{item.local}</time>
          {item.repeatedHour && " (Saat tekrarlanır; ilk oluşum gösterildi.)"}
        </li>)}
      </ol>
      <p className="text-xs text-slate-400">Önümüzdeki 35 gün için en fazla 5 tarih.</p>
      {result.skippedLocal.length > 0 && <p role="status" className="text-xs text-amber-300">
        Yaz saati geçişinde var olmayan saatler atlandı: {result.skippedLocal.join(", ")}.
      </p>}
    </div>}
  </section>;
}
