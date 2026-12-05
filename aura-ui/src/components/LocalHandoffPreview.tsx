import { useState } from "react";
import {
  buildHandoffPreview, compareLocalCandidates, formatEuros, HANDOFF_KINDS,
  MAX_AMOUNT, MAX_NAME, POLICIES, type HandoffKind, type LocalCandidate, type Policy,
} from "../research/localHandoffPreview";

const startingCandidates: [LocalCandidate, LocalCandidate] = [
  { name: "Örnek A", price: "59,90", fees: "6,90", policy: "unknown" },
  { name: "Örnek B", price: "65", fees: "0", policy: "conditional" },
];

export default function LocalHandoffPreview() {
  const [kind, setKind] = useState<HandoffKind>("reservation");
  const [budget, setBudget] = useState("66");
  const [candidates, setCandidates] = useState(startingCandidates);
  const [draft, setDraft] = useState("");
  const comparison = compareLocalCandidates(budget, candidates);
  function updateCandidate(index: 0 | 1, patch: Partial<LocalCandidate>) {
    setDraft("");
    setCandidates(current => index === 0 ? [{ ...current[0], ...patch }, current[1]] : [current[0], { ...current[1], ...patch }]);
  }
  return <section aria-label="Yerel sipariş ve rezervasyon karşılaştırması" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Sipariş ve rezervasyon karşılaştırması</h3>
    <p className="text-sm text-slate-400">
      Kurgusal örnekleri kendi araştırma notlarınla değiştir. AURA güncel fiyatı veya iptal koşullarını doğrulamaz,
      sağlayıcıya bağlanmaz ve hiçbir işlem yapmaz. Yalnızca bu oturumda, EUR üzerinden önizleme.
    </p>
    <label className="block text-sm">İşlem türü <select value={kind} onChange={event => {
      setDraft(""); setKind(event.currentTarget.value as HandoffKind);
    }}>
      {Object.entries(HANDOFF_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label className="block text-sm">Bütçe (EUR) <input value={budget} inputMode="decimal" maxLength={MAX_AMOUNT} onChange={event => {
      setDraft(""); setBudget(event.currentTarget.value);
    }} /></label>
    {([0, 1] as const).map(index => <fieldset key={index} className="space-y-2 rounded border border-cyan-900 p-2">
      <legend>Seçenek {index + 1}</legend>
      <label className="block text-sm">Ad <input value={candidates[index].name} maxLength={MAX_NAME}
        onChange={event => updateCandidate(index, { name: event.currentTarget.value })} /></label>
      <label className="block text-sm">Bedel (EUR) <input value={candidates[index].price} inputMode="decimal" maxLength={MAX_AMOUNT}
        onChange={event => updateCandidate(index, { price: event.currentTarget.value })} /></label>
      <label className="block text-sm">Tüm ek ücretler (EUR) <input value={candidates[index].fees} inputMode="decimal" maxLength={MAX_AMOUNT}
        onChange={event => updateCandidate(index, { fees: event.currentTarget.value })} /></label>
      <label className="block text-sm">İptal/iade notu <select value={candidates[index].policy}
        onChange={event => updateCandidate(index, { policy: event.currentTarget.value as Policy })}>
        {Object.entries(POLICIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {comparison && <p className="text-sm">
        Girilen toplam: {formatEuros(comparison.candidates[index].total)} · {
          comparison.candidates[index].remaining >= 0 ? "Bütçe içinde" : "Bütçe dışında"
        }
      </p>}
      <button className="astral-pill" type="button" disabled={!comparison}
        onClick={() => comparison && setDraft(buildHandoffPreview(kind, comparison, index))}>
        Seçenek {index + 1} için inceleme taslağı
      </button>
    </fieldset>)}
    {!comparison && <p role="status" className="text-sm">Her seçenek için ad, bedel ve ek ücreti yaz. Bütçe sıfırdan büyük olmalı; ek ücret yoksa 0 gir.</p>}
    {draft && <label className="block text-sm">İnceleme taslağı (gönderilmedi)
      <textarea className="mt-1 block w-full" readOnly rows={8} value={draft} />
    </label>}
  </section>;
}
