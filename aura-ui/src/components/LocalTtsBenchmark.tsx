import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DrawerVoiceVisibility } from "./drawerVoiceVisibility";
import { canBenchmarkLocalTts, getVoiceReadiness, requestLocalBenchmarkTts, requestLocalBenchmarkStt } from "../api/client";
import { measureLocalTts } from "../voice/localTtsBenchmark";
import { measureLocalStt } from "../voice/localSttBenchmark";

type BenchmarkMode = "tts" | "stt" | "corpus";
type BenchmarkRun = { controller: AbortController; deadline: ReturnType<typeof window.setTimeout> | null };

export default function LocalTtsBenchmark({ disabled }: { disabled: boolean }) {
  const current = useRef<BenchmarkRun | null>(null);
  const visible = useContext(DrawerVoiceVisibility);
  const eligibility = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(
    Awaited<ReturnType<typeof measureLocalTts>> & { kind: "tts" }
  ) | (Awaited<ReturnType<typeof measureLocalStt>> & { kind: "stt" | "corpus" }) | null>(null);
  const [mode, setMode] = useState<BenchmarkMode>("tts");
  const [status, setStatus] = useState("");
  const take = useCallback((run: BenchmarkRun) => {
    if (current.current !== run) return false;
    current.current = null;
    if (run.deadline !== null) window.clearTimeout(run.deadline);
    return true;
  }, []);
  const cancel = useCallback((run: BenchmarkRun | null, message: string) => {
    if (!run || !take(run)) return;
    run.controller.abort();
    setBusy(false);
    setStatus(message);
  }, [take]);

  useLayoutEffect(() => () => {
    eligibility.current = false;
    const pending = current.current;
    if (pending && take(pending)) pending.controller.abort();
  }, [take]);
  useLayoutEffect(() => {
    // Update only for a committed tab/permission state, not an abandoned render.
    eligibility.current = visible && !disabled;
    if (!eligibility.current) cancel(current.current, visible
      ? "Ölçüm durduruldu. Başka bir ses işlemi başladı."
      : "Ölçüm durduruldu. Ses sekmesinden ayrıldın.");
  }, [visible, disabled, cancel]);
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState !== "visible") cancel(current.current, "Ölçüm durduruldu. AURA görünür değil.");
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [cancel]);

  async function measure(kind: BenchmarkMode = "tts") {
    const mayRequest = () => eligibility.current && canBenchmarkLocalTts() && document.visibilityState === "visible";
    if (!mayRequest() || current.current) return;
    const run: BenchmarkRun = { controller: new AbortController(), deadline: null };
    current.current = run;
    const signal = run.controller.signal;
    const owns = () => current.current === run && !signal.aborted;
    const confirmScope = () => {
      if (!owns() || !mayRequest()) throw new DOMException("Benchmark scope changed", "AbortError");
    };
    run.deadline = window.setTimeout(() => cancel(run, "Ölçüm zaman aşımına uğradı."), 65_000);
    setBusy(true);
    setMode(kind);
    setStatus("");
    setResult(null);
    const synthesize: typeof requestLocalBenchmarkTts = (text, requestSignal) => {
      confirmScope();
      return requestLocalBenchmarkTts(text, requestSignal);
    };
    const transcribe: typeof requestLocalBenchmarkStt = (audio, requestSignal) => {
      confirmScope();
      return requestLocalBenchmarkStt(audio, requestSignal);
    };
    try {
      const ready = await getVoiceReadiness(signal);
      confirmScope();
      const tts = ready.tts_readiness;
      if (tts.provider !== "piper" || !tts.registered || !tts.turkish_config_validated) {
        setStatus("Yerel Türkçe Piper hazır değil.");
        return;
      }
      const measured = kind === "tts"
        ? { kind, ...(await measureLocalTts({ signal, synthesize })) } as const
        : { kind, ...(await measureLocalStt({ signal, synthesize,
          transcribe, profile: kind === "corpus" ? "corpus" : "repeat" })) } as const;
      confirmScope();
      setResult(measured);
    } catch {
      if (owns()) setStatus(mayRequest()
        ? "Yerel ses ölçümü alınamadı. AURA Core durumunu kontrol edip yeniden dene."
        : "Ölçüm durduruldu.");
    } finally {
      if (take(run)) setBusy(false);
    }
  }

  if (!canBenchmarkLocalTts()) return null;
  const visibleRun = current.current;

  return <section className="mt-2 space-y-2" aria-label="Yerel Türkçe ses üretimi ölçümü">
    <p>Sabit örnek istekler. Mikrofon açılmaz, ses çalınmaz ve metin komut olarak gönderilmez.</p>
    <button className="astral-pill" type="button" disabled={!visible || disabled || busy} onClick={() => void measure()}>
      {busy && mode === "tts" ? "Ses üretimi ölçülüyor…" : "Türkçe ses üretimini sessizce ölç"}
    </button>
    <button className="astral-pill ml-2" type="button" disabled={!visible || disabled || busy} onClick={() => void measure("stt")}>
      {busy && mode === "stt" ? "Konuşma tanıma ölçülüyor…" : "Mikrofonsuz Türkçe tanımayı ölç"}
    </button>
    <button className="astral-pill ml-2" type="button" disabled={!visible || disabled || busy} onClick={() => void measure("corpus")}>
      {busy && mode === "corpus" ? "Türkçe örnek kümesi ölçülüyor…" : "Üç farklı Türkçe cümleyi ölç"}
    </button>
    {busy && <button className="astral-pill ml-2" type="button" onClick={() => cancel(visibleRun, "Ölçüm durduruldu.")}>Ölçümü durdur</button>}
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
