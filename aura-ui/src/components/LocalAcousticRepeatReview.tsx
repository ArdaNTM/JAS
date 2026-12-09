import { useEffect, useId, useRef, useState } from "react";
import {
  MAX_ACOUSTIC_RECEIPT_BYTES, acousticMs, readLocalAcousticSample,
} from "../voice/localAcousticComparison";
import {
  ACOUSTIC_REPEAT_MIN, ACOUSTIC_REPEAT_LIMIT, ACOUSTIC_UPPER_TAIL_MIN,
  LocalRepeatError, localRepeatGroup, localRepeatSideBySide, roundRepeatMicros,
  downloadAcousticRepeatReport, localAcousticRepeatReport,
  type LocalRepeatGroup, type RepeatStatistic,
} from "../voice/localAcousticRepeats";

type Slot = "cold" | "warm";
type Status = { state: "empty" } | { state: "pending"; loaded: number; total: number }
  | { state: "ready"; group: LocalRepeatGroup } | { state: "invalid"; reason: string };
const empty: Status = { state: "empty" };
const labels = { cold: "Soğuk deneme dosyaları", warm: "Sıcak deneme dosyaları" };
const issues = {
  count: "Grup için 2 ile 20 arasında ölçüm dosyası seç.",
  duplicate: "Grupta temel süreleri aynı olan tekrar var. Grup yüklenmedi.",
  basis: "Grupta sessizlik eşiği veya ses paketi aktarım dayanağı farklı. Grup yüklenmedi.",
};

function GroupStatistic({ value, total }: { value?: RepeatStatistic; total?: number }) {
  if (!value || total === undefined) return <>Ölçülmedi</>;
  return <dl>
    <div><dt className="sr-only">Ortanca</dt><dd>{acousticMs(roundRepeatMicros(value.median))}</dd></div>
    <div><dt className="sr-only">Ölçüm kapsamı</dt>
      <dd>{value.count}/{total} ölçüm</dd></div>
    <div><dt className="sr-only">En düşük ve en yüksek gözlem</dt>
      <dd>{acousticMs(value.low)} – {acousticMs(value.high)}</dd></div>
    {value.p95 !== undefined && <div><dt>Gözlemsel P95</dt><dd>{acousticMs(value.p95)}</dd></div>}
  </dl>;
}

export default function LocalAcousticRepeatReview() {
  const baseId = useId();
  const disclosure = useRef<HTMLDetailsElement | null>(null);
  const inputs = useRef<Record<Slot, HTMLInputElement | null>>({ cold: null, warm: null });
  const sequence = useRef<Record<Slot, number>>({ cold: 0, warm: 0 });
  const [values, setValues] = useState<Record<Slot, Status>>({ cold: empty, warm: empty });
  const [downloadError, setDownloadError] = useState(false);
  useEffect(()=>()=>{
    sequence.current.cold++;
    sequence.current.warm++;
  },[]);
  const set = (slot: Slot, value: Status) => setValues(old => ({ ...old, [slot]: value }));
  function forget(slot: Slot, focus = false) {
    ++sequence.current[slot];
    set(slot, empty);
    setDownloadError(false);
    const input = inputs.current[slot];
    if (input) {
      input.value = "";
      if (focus) input.focus();
    }
  }

  async function load(slot: Slot, files: readonly File[]) {
    const ticket = ++sequence.current[slot];
    setDownloadError(false);
    const current = () => sequence.current[slot] === ticket;
    set(slot, { state: "pending", loaded: 0, total: files.length });
    let cursor = 0;
    try {
      if (files.length < ACOUSTIC_REPEAT_MIN || files.length > ACOUSTIC_REPEAT_LIMIT) {
        throw new LocalRepeatError("count");
      }
      const checked = [];
      // Bounded, sequential, no filename/path is used as evidence or retained.
      for (const file of files) {
        cursor += 1;
        if (!current()) return;
        if (!file.size || file.size > MAX_ACOUSTIC_RECEIPT_BYTES) throw Error();
        const raw = await file.arrayBuffer();
        if (!current()) return;
        if (raw.byteLength !== file.size) throw Error();
        checked.push(readLocalAcousticSample(new Uint8Array(raw)));
        set(slot, { state: "pending", loaded: cursor, total: files.length });
      }
      if (current()) set(slot, { state: "ready", group: localRepeatGroup(checked) });
    } catch (error) {
      if (current()) set(slot, { state: "invalid", reason: error instanceof LocalRepeatError
        ? issues[error.issue] : cursor + ". dosya geçerli bir AURA ses ölçümü değil. Grup yüklenmedi." });
    }
  }

  const cold = values.cold.state === "ready" ? values.cold.group : null;
  const warm = values.warm.state === "ready" ? values.warm.group : null;
  const view = localRepeatSideBySide(cold, warm);
  const comparable = view.relation === "comparable";
  function clearGroups() {
    forget("cold"); forget("warm");
  }
  return <details ref={disclosure} className="mt-4 min-w-0 rounded border border-cyan-950 p-3" onToggle={event => {
    if (event.target === event.currentTarget && !event.currentTarget.open) clearGroups();
  }}>
    <summary className="cursor-pointer" onClick={() => {
      if (disclosure.current?.open) clearGroups();
    }}>Tekrarlı ses denemelerini incele</summary>
    <p id={baseId} className="my-2 text-slate-300">Her grup için 2–20 yerel ölçüm seç. Soğuk ve sıcak
      etiketlerini sen verirsin; AURA cihazın ya da çalıştırılan modelin durumunu doğrulamaz.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {(["cold", "warm"] as const).map(slot => {
        const state = values[slot];
        return <div key={slot} className="min-w-0 rounded border border-slate-700 p-2">
          <label htmlFor={baseId + slot} className="block font-semibold">{labels[slot]}</label>
          <input ref={node => { inputs.current[slot] = node; }} type="file" id={baseId + slot}
            aria-describedby={baseId} accept=".json,application/json" multiple className="mt-1 block w-full min-w-0"
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              if (files.length) void load(slot, files);
            }} />
          <div role="status" className="mt-1 break-words">
            {state.state === "pending" ? state.loaded + "/" + state.total + " dosya okundu…"
              : state.state === "invalid" ? state.reason
                : state.state === "ready" ? state.group.count + " ölçüm · " + acousticMs(state.group.basis[0])
                  + " sessizlik eşiği · " + (state.group.basis[1] ? "ses paketi aktarımı dahil" : "ses paketi aktarımı hariç")
                  : ""}
          </div>
          {state.state !== "empty" && <button type="button" className="astral-pill mt-2"
            aria-label={labels[slot] + " seçimini temizle"} onClick={() => forget(slot, true)}>Temizle</button>}
        </div>;
      })}
    </div>
    {!!view.categories.length && <div className="mt-3">
      <p>Ortanca ve aralık yalnız seçili yazılım gözlemleridir. En az {ACOUSTIC_UPPER_TAIL_MIN} ölçülen
        tekrar olmadan bir aşama için gözlemsel P95 gösterilmez. Fiziksel hoparlör başlangıcı ölçülmedi.</p>
      <div aria-live="polite">
        {view.relation === "duplicate" && <p>İki grupta temel süreleri aynı olan ölçüm var; gruplar arası fark gösterilmiyor.</p>}
        {view.relation === "basis" && <p>Grupların eşik veya aktarım dayanağı farklı; gruplar arası fark gösterilmiyor.</p>}
        {comparable && <p>Ortanca farkı sıcak eksi soğuk, yalnız iki grupta da her denemede ölçülen aşamalarda hesaplanır.</p>}
      </div>
      <div className="my-2 grid gap-2 sm:grid-cols-2" aria-label="Tekil denemelerde en uzun aşamalar">
        {([["Soğuk", cold], ["Sıcak", warm]] as const).map(([label, group]) => group && <section key={label}
          className="rounded border border-cyan-950 p-2" aria-label={label + " denemelerde en uzun aşamalar"}>
          <p>Her {label.toLocaleLowerCase("tr-TR")} denemede en uzun temel aşama:</p>
          <ul className="ml-4 list-disc">
            {group.longest.parts.map(part => <li key={part.stage}>{part.label}: {part.observations}/{group.count}</li>)}
            {group.longest.ties > 0 && <li>Eşit en uzun aşamalar: {group.longest.ties}/{group.count}</li>}
          </ul>
        </section>)}
      </div>
      <p>Bu sayım örtüşmeyen temel aşamalara bakar; bir yavaşlığın nedenini kanıtlamaz.</p>
      <button type="button" className="astral-pill mt-2" disabled={values.cold.state === "pending" || values.warm.state === "pending"}
        onClick={() => {
          const report = localAcousticRepeatReport(cold, warm);
          if (!report) return;
          try { downloadAcousticRepeatReport(report); setDownloadError(false); }
          catch { setDownloadError(true); }
        }}>Tekrar özetini indir</button>
      {downloadError && <p role="status">Yerel tekrar özeti indirilemedi.</p>}
      {view.categories.map(category => <table key={category.title} className="mt-3 w-full table-fixed text-left">
        <caption className="mb-1 text-left font-semibold">{category.title} · Tekrarlar</caption>
        <thead><tr>
          <th scope="col" className="w-[33%] break-words">Aşama</th>
          <th scope="col" className="break-words">Soğuk</th>
          <th scope="col" className="break-words">Sıcak</th>
          {comparable && <th scope="col" className="break-words">Ortanca farkı</th>}
        </tr></thead>
        <tbody>
          {category.rows.map(row => <tr key={row.stage} className="border-t border-slate-700">
            <th scope="row" className="break-words py-1 font-normal">{row.label}</th>
            <td className="break-words py-1 align-top"><GroupStatistic value={row.first} total={cold?.count} /></td>
            <td className="break-words py-1 align-top"><GroupStatistic value={row.second} total={warm?.count} /></td>
            {comparable && <td className="break-words py-1 align-top">
              {row.difference === undefined ? "Karşılaştırılmadı" : acousticMs(roundRepeatMicros(row.difference), true)}
            </td>}
          </tr>)}
        </tbody>
      </table>)}
    </div>}
  </details>;
}
