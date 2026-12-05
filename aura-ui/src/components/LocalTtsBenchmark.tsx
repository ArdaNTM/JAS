import { useEffect, useRef, useState } from "react";
import { canBenchmarkLocalTts, getVoiceReadiness, requestLocalBenchmarkTts, requestLocalBenchmarkStt } from "../api/client";
import { measureLocalTts } from "../voice/localTtsBenchmark";
import { measureLocalStt } from "../voice/localSttBenchmark";

type BenchmarkMode = "tts" | "stt" | "corpus";

export default function LocalTtsBenchmark({ disabled }: { disabled: boolean }) {
  const current = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(
    Awaited<ReturnType<typeof measureLocalTts>> & { kind: "tts" }
  ) | (Awaited<ReturnType<typeof measureLocalStt>> & { kind: "stt" | "corpus" }) | null>(null);
  const [mode, setMode] = useState<BenchmarkMode>("tts");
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

  async function measure(kind: BenchmarkMode = "tts") {
    if (!canBenchmarkLocalTts() || disabled || current.current || document.visibilityState !== "visible") return;
    const run = new AbortController();
    current.current = run;
    const deadline = window.setTimeout(() => run.abort(new DOMException("Ölçüm zaman aşımına uğradı.", "TimeoutError")), 65000);
    setBusy(true);
    setMode(kind);
    setStatus("");
    setResult(null);
    try {
      const ready = await getVoiceReadiness(run.signal);
      const tts = ready.tts_readiness;
      if (tts.provider !== "piper" || !tts.registered || !tts.turkish_config_validated) {
        throw new Error("Yerel Türkçe Piper hazır değil.");
      }
      const measured = kind === "tts"
        ? { kind, ...(await measureLocalTts({ signal: run.signal, synthesize: requestLocalBenchmarkTts })) } as const
        : { kind, ...(await measureLocalStt({ signal: run.signal, synthesize: requestLocalBenchmarkTts,
          transcribe: requestLocalBenchmarkStt, profile: kind === "corpus" ? "corpus" : "repeat" })) } as const;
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
    <p>Sabit örnek istekler. Mikrofon açılmaz, ses çalınmaz ve metin komut olarak gönderilmez.</p>
    <button className="astral-pill" type="button" disabled={disabled || busy} onClick={() => void measure()}>
      {busy && mode === "tts" ? "Ses üretimi ölçülüyor…" : "Türkçe ses üretimini sessizce ölç"}
    </button>
    <button className="astral-pill ml-2" type="button" disabled={disabled || busy} onClick={() => void measure("stt")}>
      {busy && mode === "stt" ? "Konuşma tanıma ölçülüyor…" : "Mikrofonsuz Türkçe tanımayı ölç"}
    </button>
    <button className="astral-pill ml-2" type="button" disabled={disabled || busy} onClick={() => void measure("corpus")}>
      {busy && mode === "corpus" ? "Türkçe örnek kümesi ölçülüyor…" : "Üç farklı Türkçe cümleyi ölç"}
    </button>
    {busy && <button className="astral-pill ml-2" type="button" onClick={() => current.current?.abort()}>Durdur</button>}
    {status && <p role="status">{status}</p>}
    {result && <p role="status">
      {result.kind === "corpus" ? "Üç farklı cümle. " : result.kind === "stt" ? "Aynı cümleyle konuşma tanıma. " : "Ses üretimi. "}İlk istek: {result.firstRequestMs} ms. Sonraki istekler: {result.followingRequestMs.join(" / ")} ms.
      {result.kind !== "tts" && <> {result.exactMatches}/3 tanıma tam eşleşti.
        Sözcük hata oranı: {new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 })
          .format(result.wordErrors / result.referenceWords)} ({result.wordErrors} hata / {result.referenceWords} referans sözcük).
        Bu oran yalnızca bu sentetik çalışmaya aittir ve eklenen sözcüklerle %100’ü aşabilir.</>}
      {" "}İlk istek modelin soğuk açılışı demek değildir; mikrofon veya dinleme gecikmesi ölçülmez. {result.kind === "corpus" && "Farklı cümle süreleri doğrudan sıcak/soğuk performans karşılaştırması değildir."}
    </p>}
  </section>;
}
