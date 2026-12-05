import { useState } from "react";
import type { useSessionReminder } from "../automation/useSessionReminder";
import { DRAFT_TIME_ZONES, previewScheduleDraft, simulateScheduleDraft, type DraftFrequency, type DraftJob, type ScheduleSimulationStep } from "../automation/localScheduleDraft";

import { MAX_SCHEDULE_BRIEF_LENGTH, parseTurkishScheduleBrief } from "../automation/turkishScheduleBrief";

const days = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

const simulationLabels = {
  "would-run": "Çalışırdı",
  duplicate: "Yinelenen tetikleme atlanırdı",
  paused: "Kural duraklatıldığı için atlanırdı",
};

export default function ScheduleDraftPreview({ reminder }: { reminder: ReturnType<typeof useSessionReminder> }) {
  const [brief, setBrief] = useState("");
  const [briefNotice, setBriefNotice] = useState("");
  const [job, setJob] = useState<DraftJob>("daily-summary");
  const [frequency, setFrequency] = useState<DraftFrequency>("daily");
  const [zone, setZone] = useState("");
  const [time, setTime] = useState("08:30");
  const [date, setDate] = useState("");
  const [weekday, setWeekday] = useState(1);
  const [result, setResult] = useState<ReturnType<typeof previewScheduleDraft> | null>(null);
  const [error, setError] = useState("");
  const [pauseAfterFirst, setPauseAfterFirst] = useState(true);
  const [simulation, setSimulation] = useState<ScheduleSimulationStep[] | null>(null);
  const reset = () => { setResult(null); setError(""); setSimulation(null); setBriefNotice(""); };

  function fillBrief() {
    const parsed = parseTurkishScheduleBrief(brief, zone, Date.now());
    if (parsed.kind !== "ready") {
      setBriefNotice(parsed.kind === "choose-zone" ? "Önce saat dilimini seç."
        : parsed.kind === "invalid-clock" ? "Bilgisayar saati doğrulanamadı."
        : "Cümleyi tanıyamadım. Örnekteki gibi günü ve 24 saat biçiminde saati yaz.");
      return;
    }
    const { draft } = parsed;
    reset();
    setJob(draft.job);
    setFrequency(draft.frequency);
    setTime(draft.time);
    setDate(draft.date ?? "");
    setBriefNotice("Alanlar dolduruldu. Tarihleri önizlemeden hatırlatma başlamaz.");
  }

  function show() {
    reset();
    try {
      setResult(previewScheduleDraft({ job, frequency, zone, time, weekday, date }, Date.now()));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Önizleme oluşturulamadı.");
    }
  }

  return <section aria-label="Zaman kuralı taslağı" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Zaman kuralı taslağı</h3>
    <p className="text-sm text-slate-400">
      Alanları elle doldur ya da Türkçe bir cümleyle hazırla. Tarihleri önizle veya kuralı simüle et. İstersen ayrıca yalnızca açık AURA oturumunda gözüken bir hatırlatma başlat.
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
        setFrequency(value === "weekdays" || value === "weekly" || value === "once" ? value : "daily"); reset();
      }}>
        <option value="once">Bir kez</option><option value="daily">Her gün</option><option value="weekdays">Hafta içi</option><option value="weekly">Her hafta</option>
      </select>
    </label>
    {frequency === "weekly" && <label className="block text-sm">Haftanın günü
      <select className="ml-2" value={weekday}
        onChange={event => { setWeekday(Number(event.currentTarget.value)); reset(); }}>
        {days.map((label, index) => <option key={label} value={index}>{label}</option>)}
      </select>
    </label>}
    {frequency === "once" && <label className="block text-sm">Hatırlatma tarihi
      <input className="ml-2" type="date" value={date}
        onChange={event => { setDate(event.currentTarget.value); reset(); }} />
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
    <label className="block text-sm">Türkçe hatırlatma cümlesi (isteğe bağlı)
      <input className="block w-full rounded border border-cyan-900 bg-slate-950 p-2"
        aria-describedby="aura-schedule-brief-example" value={brief} maxLength={MAX_SCHEDULE_BRIEF_LENGTH}
        onChange={event => { setBrief(event.currentTarget.value); setBriefNotice(""); }} />
    </label>
    <p id="aura-schedule-brief-example" className="text-sm text-slate-400">
      Örnek: “Yarın saat 09:00’da günlük özeti hatırlat.” Önce saat dilimini seç.
    </p>
    <button className="astral-pill" type="button" disabled={!brief.trim()} onClick={fillBrief}>Alanları cümleden doldur</button>
    {briefNotice && <p role="status">{briefNotice}</p>}
    <button className="astral-pill" type="button" onClick={show}>Tarihleri önizle</button>
    {(error || reminder.error) && <p role="alert" className="text-amber-300">{error || reminder.error}</p>}
    {reminder.next && <div className="space-y-2 border border-cyan-900 p-2">
      <p role="status">Oturum hatırlatması etkin. Sıradaki: <time dateTime={reminder.next.atUtc}>{reminder.next.local}</time>.</p>
      <button className="astral-pill" type="button" onClick={reminder.stop}>Hatırlatmayı durdur</button>
    </div>}
    {result && <div className="space-y-2" aria-label="Hesaplanan tarihler">
      <p className="text-xs text-cyan-300">Önizleme · Etkin değil · {result.zone}</p>
      <ol className="space-y-1">
        {result.dates.map(item => <li key={item.atUtc}>
          <time dateTime={item.atUtc}>{item.local}</time>
          {item.repeatedHour && " (Saat tekrarlanır; ilk oluşum gösterildi.)"}
        </li>)}
      </ol>
      <p className="text-xs text-slate-400">{frequency === "once" ? "Seçilen tarihte yalnızca bir kez." : "Önümüzdeki 35 gün için en fazla 5 tarih."}</p>
      {result.dates.length > 0 && !reminder.next && <div className="space-y-2">
        <p className="text-xs text-slate-400">Kural kaydedilmez. Uygulama kapanınca durur ve kaçırılan bildirimleri geriye dönük göstermez.</p>
        <button className="astral-pill" type="button"
          onClick={() => reminder.start({ job, frequency, zone, time, weekday, date })}>Bu oturumda hatırlat</button>
      </div>}
      {result.dates.length > 0 && <div className="space-y-2 border-t border-cyan-900 pt-2">
        <label className="block text-sm">
          <input type="checkbox" className="mr-2" checked={pauseAfterFirst} onChange={event => {
            setPauseAfterFirst(event.currentTarget.checked); setSimulation(null);
          }} />
          İlk çalışmadan sonra duraklatmayı simüle et
        </label>
        <button className="astral-pill" type="button" onClick={() => setSimulation(simulateScheduleDraft(result, pauseAfterFirst))}>
          Kuralı simüle et
        </button>
        {simulation && <div aria-label="Simülasyon sonucu">
          <p role="status" className="text-xs text-cyan-300">Simülasyon · Hiçbir görev çalışmadı veya bildirim gönderilmedi.</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {simulation.map((step, index) => <li key={index}>
              {step.kind === "pause" ? "Örnek duraklatma" : <>
                <time dateTime={step.atUtc}>{step.local}</time>: {simulationLabels[step.decision]}
              </>}
            </li>)}
          </ol>
        </div>}
      </div>}
      {result.skippedLocal.length > 0 && <p role="status" className="text-xs text-amber-300">
        Yaz saati geçişinde var olmayan saatler atlandı: {result.skippedLocal.join(", ")}.
      </p>}
    </div>}
  </section>;
}
