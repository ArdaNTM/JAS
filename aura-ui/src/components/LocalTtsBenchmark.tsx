import { useEffect, useRef, useState } from "react";
import { canBenchmarkLocalTts, getVoiceReadiness, requestLocalBenchmarkTts } from "../api/client";
import { measureLocalTts } from "../voice/localTtsBenchmark";

export default function LocalTtsBenchmark({ disabled }: { disabled: boolean }) {
  const current = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof measureLocalTts>> | null>(null);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const hide = () => { if (document.visibilityState !== "visible") current.current?.abort(); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      const pending = current.current;
      current.current = null;
      pending?.abort();
    };
  }, []);
  useEffect(() => {
    if (disabled) current.current?.abort();
  }, [disabled]);

  async function measure() {
    if (!canBenchmarkLocalTts() || disabled || current.current || document.visibilityState !== "visible") return;
    const run = new AbortController();
    current.current = run;
    const deadline = window.setTimeout(() => run.abort(new DOMException("Ölçüm zaman aşımına uğradı.", "TimeoutError")), 65000);
    setBusy(true);
    setStatus("");
    setResult(null);
    try {
      const ready = await getVoiceReadiness(run.signal);
      const tts = ready.tts_readiness;
      if (tts.provider !== "piper" || !tts.registered || !tts.turkish_config_validated) {
        throw new Error("Yerel Türkçe Piper hazır değil.");
      }
      const measured = await measureLocalTts({ signal: run.signal, synthesize: requestLocalBenchmarkTts });
      if (current.current === run && !run.signal.aborted) setResult(measured);
    } catch (error) {
      if (current.current === run) {
        setStatus(run.signal.aborted
          ? run.signal.reason?.name === "TimeoutError" ? "Ölçüm zaman aşımına uğradı." : "Ölçüm durduruldu."
          : error instanceof Error ? error.message : "Yerel ses ölçümü alınamadı.");
      }
    } finally {
      window.clearTimeout(deadline);
      if (current.current === run) {
        current.current = null;
        setBusy(false);
      }
    }
  }

  if (!canBenchmarkLocalTts()) return null;

  return <section className="mt-2 space-y-2" aria-label="Yerel Türkçe ses üretimi ölçümü">
    <p>Üç sabit örnek istek. Ses çalınmaz, mikrofon açılmaz ve örnek kaydedilmez.</p>
    <button className="astral-pill" type="button" disabled={disabled || busy} onClick={() => void measure()}>
      {busy ? "Ses üretimi ölçülüyor…" : "Türkçe ses üretimini sessizce ölç"}
    </button>
    {busy && <button className="astral-pill ml-2" type="button" onClick={() => current.current?.abort()}>Durdur</button>}
    {status && <p role="status">{status}</p>}
    {result && <p role="status">
      İlk istek: {result.firstRequestMs} ms. Sonraki istekler: {result.followingRequestMs.join(" / ")} ms.
      İlk istek, modelin soğuk açılışı demek değildir; sonuç konuşma veya dinleme gecikmesini ölçmez.
    </p>}
  </section>;
}
