import { useId, useRef, useState } from "react";
import LocalAcousticRepeatReview from "./LocalAcousticRepeatReview";
import {
  MAX_ACOUSTIC_RECEIPT_BYTES, WORKLET, QUIET, LocalAcousticFileError, acousticMs,
  compareLocalAcousticSamples, readLocalAcousticSample, type LocalAcousticSample,
} from "../voice/localAcousticComparison";

type Slot = "before" | "after";
type Reading = { state: "empty" | "reading" } | { state: "done"; sample: LocalAcousticSample }
  | { state: "error"; message: string };
const empty: Reading = { state: "empty" };
const errors: Record<LocalAcousticFileError["kind"], string> = {
  size: "Dosya boş veya 16 KiB sınırını aşıyor.",
  encoding: "Dosya geçerli UTF-8 metni değil.",
  format: "Yalnız bu ekrandan indirilen, değiştirilmemiş AURA ses ölçümü dosyası açılır.",
  stages: "Dosyadaki süreler veya aşamaların toplamı tutarlı değil.",
};

export default function LocalAcousticComparison() {
  const sectionId = useId();
  const disclosure = useRef<HTMLDetailsElement | null>(null);
  const fileInputs = useRef<Record<Slot, HTMLInputElement | null>>({ before: null, after: null });
  const sequence = useRef<Record<Slot, number>>({ before: 0, after: 0 });
  const [values, setValues] = useState<Record<Slot, Reading>>({ before: empty, after: empty });
  const [reviewEpoch, setReviewEpoch] = useState(0);
  const set = (slot: Slot, value: Reading) => setValues(old => ({ ...old, [slot]: value }));

  async function load(slot: Slot, file: File) {
    const generation = ++sequence.current[slot];
    set(slot, { state: "reading" });
    try {
      if (!file.size || file.size > MAX_ACOUSTIC_RECEIPT_BYTES) throw new LocalAcousticFileError("size");
      const bytes = await file.arrayBuffer();
      if (bytes.byteLength !== file.size) throw new LocalAcousticFileError("size");
      const sample = readLocalAcousticSample(new Uint8Array(bytes));
      if (sequence.current[slot] === generation) set(slot, { state: "done", sample });
    } catch (error) {
      if (sequence.current[slot] === generation) {
        set(slot, { state: "error", message: error instanceof LocalAcousticFileError
          ? errors[error.kind] : "Seçilen yerel dosya okunamadı." });
      }
    }
  }
  function forget(slot: Slot) {
    ++sequence.current[slot];
    set(slot, empty);
    if (fileInputs.current[slot]) fileInputs.current[slot].value = "";
  }
  function clearAndFocus(slot: Slot) {
    forget(slot);
    fileInputs.current[slot]?.focus();
  }

  const before = values.before.state === "done" ? values.before.sample : null;
  const after = values.after.state === "done" ? values.after.sample : null;
  function clearReview() {
    forget("before"); forget("after"); setReviewEpoch(epoch => epoch + 1);
  }

  const view = compareLocalAcousticSamples(before, after);
  const sameBasis = view.compatibility === "same" && !view.indistinguishable;
  const basis = (sample: LocalAcousticSample) =>
    acousticMs(sample.stages[QUIET]) + " sessizlik eşiği, " +
    (sample.stages[WORKLET] === undefined ? "ses paketi aktarımı hariç" : "ses paketi aktarımı dahil");
  return <details ref={disclosure} className="mt-3 min-w-0 rounded border border-cyan-950 p-3 text-xs" onToggle={event => {
    if (event.target === event.currentTarget && !event.currentTarget.open) clearReview();
  }}>
    <summary className="cursor-pointer" onClick={() => {
      // The native toggle event is deferred and can be coalesced by rapid
      // close/reopen in one event loop. Closing from this control clears now.
      if (disclosure.current?.open) clearReview();
    }}>Kayıtlı ses ölçümlerini karşılaştır</summary>
    <p id={sectionId} className="my-2 text-slate-300">Dosyaları yalnız bu tarayıcı okur. Mikrofon açılmaz,
      sunucuya bir şey gönderilmez. Bölümü kapatınca seçimler unutulur.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {(["before", "after"] as const).map(slot => {
        const label = slot === "before" ? "Önceki ölçüm" : "Yeni ölçüm";
        const value = values[slot];
        return <div key={slot} className="min-w-0 rounded border border-slate-700 p-2">
          <label htmlFor={sectionId + slot} className="block font-semibold">{label}</label>
          <input ref={node => { fileInputs.current[slot] = node; }} type="file" id={sectionId + slot}
            aria-describedby={sectionId} accept=".json,application/json" className="mt-1 block w-full min-w-0"
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void load(slot, file);
            }} />
          <div role="status" className="mt-1 break-words">
            {value.state === "reading" ? "Dosya yerelde okunuyor…" :
              value.state === "done" ? basis(value.sample) :
                value.state === "error" ? value.message : ""}
          </div>
          {value.state !== "empty" && <button type="button" className="astral-pill mt-2"
            onClick={() => clearAndFocus(slot)} aria-label={label + " seçimini temizle"}>Temizle</button>}
        </div>;
      })}
    </div>
    {!!view.categories.length && <div className="mt-3">
      <p className="mb-2 text-slate-300">Bunlar tekil yazılım ölçümleri. Hoparlörden ilk sesi, mikrofon
        gecikmesini veya bir saniye hedefini doğrulamaz. Aynı donanım, model ve deneme koşullarını kullan.</p>
      <div aria-live="polite">
        {view.compatibility === "quiet" && <p>Sessizlik eşikleri farklı; farklar gösterilmiyor.</p>}
        {view.compatibility === "transfer" && <p>Ses paketi aktarımı yalnız bir toplamda ölçülmüş; farklar gösterilmiyor.</p>}
        {view.indistinguishable && <p>Temel süreler birebir aynı; iki ayrı ölçüm sonucu olduğu doğrulanamıyor.</p>}
        {sameBasis && <p>Fark: yeni eksi önceki. Negatif değer bu denemede daha kısa bekleme demek.</p>}
      </div>
      {view.categories.map(category => <table key={category.title} className="mt-3 w-full table-fixed text-left">
        <caption className="mb-1 text-left font-semibold">{category.title}</caption>
        <thead><tr>
          <th scope="col" className="w-[36%] break-words">Aşama</th>
          <th scope="col" className="break-words">Önceki</th>
          <th scope="col" className="break-words">Yeni</th>
          {sameBasis && <th scope="col" className="break-words">Fark</th>}
        </tr></thead>
        <tbody>
          {category.rows.map(row => <tr key={row.key} className="border-t border-slate-700">
            <th scope="row" className="break-words py-1 font-normal">{row.label}</th>
            <td className="break-words py-1 align-top">{acousticMs(row.first)}</td>
            <td className="break-words py-1 align-top">{acousticMs(row.second)}</td>
            {sameBasis && <td className="break-words py-1 align-top">{acousticMs(row.difference, true)}</td>}
          </tr>)}
        </tbody>
      </table>)}
    </div>}
    <LocalAcousticRepeatReview key={reviewEpoch} />
  </details>;
}
