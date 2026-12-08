import { useEffect, useRef, useState } from "react";
import { getLiveVoiceDiagnostics } from "../api/client";
import {
  describeLocalPiperContinuity, liveVoiceModelProfileLabels, liveVoiceOutcomeLabels, liveVoicePrewarmLabels, type LiveVoiceDiagnostics as Snapshot,
  type VoiceDurationSummary,
} from "../voice/liveVoiceStatus";

function Timings({ label, summary }: { label: string; summary: VoiceDurationSummary }) {
  return <>
    <dt>{label}</dt>
    <dd>{summary.samples > 0 && summary.median_ms !== null && summary.p95_ms !== null
      ? `${summary.samples} ölçüm · ortanca ${summary.median_ms} ms · %95 sınırı ${summary.p95_ms} ms`
      : "Henüz ölçüm yok."}</dd>
  </>;
}

export default function LiveVoiceDiagnostics() {
  const request = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "read" | "failed">("idle");

  useEffect(() => () => request.current?.abort(), []);

  function dismiss() {
    // Don't retain or silently refresh diagnostics after the owner closes it.
    request.current?.abort();
    request.current = null;
    setSnapshot(null);
    setStatus("idle");
  }

  async function read() {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setStatus("loading");
    setSnapshot(null);
    try {
      const result = await getLiveVoiceDiagnostics(current.signal);
      if (request.current !== current || current.signal.aborted) return;
      setSnapshot(result);
      setStatus("read");
    } catch {
      if (request.current === current && !current.signal.aborted) setStatus("failed");
    } finally {
      if (request.current === current) request.current = null;
    }
  }

  const turns = snapshot?.turns;
  const piper = snapshot?.piper_continuity;
  return <details className="mt-3 rounded border border-cyan-950 p-3 text-xs"
    onToggle={event => { if (!event.currentTarget.open) dismiss(); }}>
    <summary className="cursor-pointer">Yerel sohbet modeli ölçümleri</summary>
    <p>Bu kontrol mikrofonu veya modeli başlatmaz. Ölçümler yalnızca Core belleğindedir.</p>
    <button className="astral-pill" type="button" disabled={status === "loading"}
      onClick={() => void read()}>{status === "loading" ? "Okunuyor…" : "Ölçümleri oku"}</button>
    {status === "failed" && <p role="status">Yerel sohbet ölçümleri okunamadı.</p>}
    {snapshot && <div role="status" aria-live="polite">
      {snapshot.local_model_profile && Object.hasOwn(liveVoiceModelProfileLabels, snapshot.local_model_profile)
        && <p>{liveVoiceModelProfileLabels[snapshot.local_model_profile]}</p>}
      <p>Ön yükleme: {liveVoicePrewarmLabels[snapshot.prewarm] ?? "Durum bilinmiyor."}</p>
      {piper && <>
        <p>Türkçe yanıt sesi: {describeLocalPiperContinuity(piper)}</p>
        {piper.read === "observed" && typeof piper.recovery_enabled === "boolean" &&
          <p>Kesinti sonrası yeniden hazırlama: {piper.recovery_enabled ? "açık" : "kapalı"}.</p>}
        <p>Bu yalnız okuma anındaki durumdur; hoparlörü veya ilk duyulan sesi ölçmez.</p>
      </>}
      {turns ? <>
        <p>Ölçüm anında: {turns.active ? "Bir konuşma isteği işleniyor." : "İşlenen konuşma isteği yok."}
          {turns.waiting ? " Bir istek sırada." : ""}</p>
        <dl>
          <Timings label="Sıraya girişten model işleminin başlamasına" summary={turns.admission} />
          {snapshot.local_model_profile === "verify_each_turn" && turns.model_catalog_check && <>
            <Timings label="Onaylı model kimliğini yerelde doğrulama" summary={turns.model_catalog_check.accepted} />
            <Timings label="Model kimliği doğrulanamadığında geçen süre" summary={turns.model_catalog_check.refused} />
          </>}
          <Timings label="Model işleminden ilk boş olmayan metne" summary={turns.provider_to_visible_text} />
          <Timings label="Model işleminden tamamlanan bağlantının kapanmasına" summary={turns.completed_provider_to_cleanup} />
          <Timings label="Ollama bildirimi: model yükleme" summary={turns.ollama_reported.load} />
          <Timings label="Ollama bildirimi: girdiyi işleme" summary={turns.ollama_reported.prompt} />
          <Timings label="Ollama bildirimi: yanıtı üretme" summary={turns.ollama_reported.generation} />
          {Object.entries(liveVoiceOutcomeLabels).map(([outcome, label]) => {
            const count = turns.outcomes[outcome as keyof typeof liveVoiceOutcomeLabels];
            return count > 0 ? <div key={outcome}><dt>{label}</dt><dd>{count}</dd></div> : null;
          })}
        </dl>
        <p>Süre özetleri en fazla son {turns.sample_limit} uygun örneği kapsar.
          Ollama süreleri yalnızca tamamlanan isteklerde modelden gelen bildirimlerdir.
          Ses tanıma, anlamlı ilk cümle, hoparlör ve toplam konuşma gecikmesi burada ölçülmez.</p>
      </> : <p>Bu kurulumda izlenen yerel sohbet yolu yok.</p>}
    </div>}
  </details>;
}
