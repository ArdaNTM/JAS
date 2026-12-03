import { useState } from "react";
import { applyOfflineImageExample, type OfflineImageExample } from "../api/client";

export default function OfflineImageExamplePanel() {
  const [result, setResult] = useState<OfflineImageExample | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function apply() {
    setBusy(true);
    setError("");
    try {
      setResult(await applyOfflineImageExample());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Örnek işlenemedi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded border border-cyan-900 p-3" aria-label="Çevrimdışı görüntü denemesi">
      <h3 className="font-semibold text-cyan-200">Çevrimdışı görüntü denemesi</h3>
      <p className="text-slate-400">AURA, yerleşik örneğin bir kopyasını gri tona çevirir. Dosya yüklenmez veya değiştirilmez.</p>
      {!result && <button type="button" disabled={busy} onClick={() => void apply()}
        className="rounded border border-cyan-800 px-3 py-2 text-cyan-200 disabled:opacity-50">
        {busy ? "İşleniyor…" : "Örnek üzerinde uygula"}
      </button>}
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      {result && <>
        <div className="grid max-w-sm grid-cols-2 gap-3">
          {([["Orijinal örnek", result.original], ["İşlenmiş kopya", result.processed]] as const).map(([label, colors]) => (
            <figure key={label}>
              <div aria-hidden="true" className="grid grid-cols-3 overflow-hidden rounded">
                {colors.map(([r, g, b], i) => <span key={i} className="aspect-square" style={{ backgroundColor: `rgb(${r}, ${g}, ${b})` }} />)}
              </div>
              <figcaption className="mt-1 text-slate-300">{label}</figcaption>
            </figure>
          ))}
        </div>
        <p role="status" className="sr-only">Gri tonlu kopya hazır. Orijinal örnek korunuyor.</p>
        <button type="button" onClick={() => setResult(null)} className="rounded border border-cyan-800 px-3 py-2 text-cyan-200">
          Kopyayı kaldır
        </button>
      </>}
    </section>
  );
}
