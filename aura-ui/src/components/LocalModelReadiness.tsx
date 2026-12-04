import { useEffect, useRef, useState } from "react";
import { canCheckLocalModels, checkConfiguredLocalModels } from "../api/client";
import { parseLocalModelReadiness, type LocalModelReadiness as Readiness } from "../models/localModelReadiness";
import { routeTasks } from "../models/localRoutePreview";

const labels = { chat: "Sohbet", code: "Kod", vision: "Görsel" };
const states = { unchecked: "Kontrol edilmedi", unconfigured: "Model atanmadı", installed: "Kurulu", missing: "Kurulu değil" };

export default function LocalModelReadiness() {
  const request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<Readiness | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setFailed(false);
  }

  async function check() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setFailed(false);
    try {
      const result = parseLocalModelReadiness(await checkConfiguredLocalModels(
        AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)]),
      ));
      if (request.current === controller) setResult(result);
    } catch {
      if (request.current === controller) setFailed(true);
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  return <section aria-label="Kurulu yerel model kontrolü" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Kurulu yerel modeller</h3>
    <p className="text-sm text-slate-400">
      AURA Core’un kendi cihazındaki Ollama’da yalnızca yapılandırılmış model rollerinin kurulum durumuna bak.
      Kurulu olması çalıştırma veya uzmanlık doğrulaması değildir. Model çalıştırılmaz, indirilmez ve buluta geçilmez.
    </p>
    {canCheckLocalModels() ? <>
      <button className="astral-pill" type="button" disabled={busy} onClick={() => void check()}>
        {busy ? "Kontrol ediliyor…" : "Yerel modelleri kontrol et"}
      </button>
      {busy && <button className="astral-pill" type="button" onClick={cancel}>İptal et</button>}
    </> : <p>Bu kontrol yalnızca aynı cihazdaki yerel AURA oturumunda kullanılabilir.</p>}
    {failed && <p role="status">Yerel model durumu alınamadı.</p>}
    {result && <div role="status">
      {result.status !== "checked"
        ? <p>{result.status === "disabled" ? "AURA için bu cihazda Ollama yapılandırılmamış." : "Yerel Ollama envanteri alınamadı."}</p>
        : <ul>{routeTasks.map(role => <li key={role}>{labels[role]}: {states[result.roles[role]]}</li>)}</ul>}
    </div>}
  </section>;
}
