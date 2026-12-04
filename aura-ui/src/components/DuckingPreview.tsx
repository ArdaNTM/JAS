import { useState } from "react";
import { DUCKING_LENGTH_MS, simulateLocalDucking, type DuckingScenario, type DuckingStrength } from "../voice/duckingPreview";

const x = (ms: number) => ms * 320 / DUCKING_LENGTH_MS;
const y = (gain: number) => 70 - gain * 60;

export default function DuckingPreview() {
  const [scenario, setScenario] = useState<DuckingScenario>("single");
  const [strength, setStrength] = useState<DuckingStrength>("normal");
  const [preview, setPreview] = useState<ReturnType<typeof simulateLocalDucking> | null>(null);
  return <section aria-label="Arka plan sesi simülasyonu" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Arka plan sesi simülasyonu</h3>
    <p className="text-sm text-slate-400">
      AURA konuştuğunda örnek bir arka plan sesinin kısılıp geri yükselmesini hesaplar.
      Ses çalmaz, Spotify’a bağlanmaz ve bilgisayarın sesini değiştirmez.
    </p>
    <label className="block text-sm">Konuşma örneği
      <select className="ml-2" value={scenario} onChange={event => {
        setScenario(event.currentTarget.value === "repeated" ? "repeated" : "single"); setPreview(null);
      }}>
        <option value="single">Tek cümle</option><option value="repeated">Arka arkaya iki cümle</option>
      </select>
    </label>
    <label className="block text-sm">Kısma miktarı
      <select className="ml-2" value={strength} onChange={event => {
        const value = event.currentTarget.value;
        setStrength(value === "light" || value === "strong" ? value : "normal"); setPreview(null);
      }}>
        <option value="light">Hafif</option><option value="normal">Orta</option><option value="strong">Güçlü</option>
      </select>
    </label>
    <button className="astral-pill" type="button" onClick={() => setPreview(simulateLocalDucking(scenario, strength))}>Ses eğrisini simüle et</button>
    {preview && <div className="space-y-1">
      <svg viewBox="0 0 320 80" className="w-full max-w-sm" role="img" aria-label="Örnek ses seviyesi eğrisi, gölgeli alanlar konuşma anlarını gösterir">
        {preview.intervals.map(({ start, end }) => <rect key={start} x={x(start)} y="0" width={x(end - start)} height="80" fill="#164e63" />)}
        <polyline fill="none" stroke="#67e8f9" strokeWidth="2"
          points={preview.samples.map(point => `${x(point.timeMs)},${y(point.gain)}`).join(" ")} />
      </svg>
      <p role="status" className="text-sm">Simülasyon: %100 → %{Math.round(preview.floor * 100)} → %100. Hiçbir ses ayarı değişmedi.</p>
    </div>}
  </section>;
}
