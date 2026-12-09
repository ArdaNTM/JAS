import { useEffect, useRef, useState } from "react";
import { getLiveVoiceDiagnostics } from "../api/client";
import {
  describeLocalPiperContinuity, localVoiceStageReceipt, liveVoiceModelProfileLabels, liveVoiceOutcomeLabels, liveVoicePrewarmLabels, type LiveVoiceDiagnostics as Snapshot,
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
  const exported=useRef<string|null>(null);
  function forgetExport(){
    if (exported.current) URL.revokeObjectURL(exported.current);
    exported.current=null;
  }
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "read" | "failed">("idle");

  useEffect(()=>()=>{
    const pending=request.current;
    request.current=null;
    pending?.abort();
    forgetExport();
  },[]);

  async function read() {
    request.current?.abort();
    forgetExport();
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
  const output = turns?.local_stream_delivery;
  const delayed = output ? Object.values(output.deadlines).reduce((total, count) => total + count, 0) : 0;
  function saveStageReceipt(){
    const report=snapshot&&localVoiceStageReceipt(snapshot);
    if (!report) return;
    forgetExport();
    exported.current=URL.createObjectURL(new Blob([report],{type:"application/json"}));
    const file=document.createElement("a");
    file.href=exported.current;
    file.download="aura-yerel-yanit-adimlari.json";
    file.click();
  }
  return <>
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
          {output && (delayed > 0 || output.first_interim_write.samples > 0) && <>
            <Timings label="İlk ara metni yerel bağlantıya gönderme beklemesi" summary={output.first_interim_write} />
            {delayed > 0 && <div>
              <dt>Metni yerel bağlantıya gönderirken süre doldu (sonuçlara dahil)</dt>
              <dd>{delayed}</dd>
            </div>}
          </>}
          <Timings label="Model işleminden tamamlanan bağlantının kapanmasına" summary={turns.completed_provider_to_cleanup} />
          <Timings label="Ollama bildirimi: model yükleme" summary={turns.ollama_reported.load} />
          <Timings label="Ollama bildirimi: girdiyi işleme" summary={turns.ollama_reported.prompt} />
          <Timings label="Ollama bildirimi: yanıtı üretme" summary={turns.ollama_reported.generation} />
          {Object.entries(liveVoiceOutcomeLabels).map(([outcome, label]) => {
            const count = turns.outcomes[outcome as keyof typeof liveVoiceOutcomeLabels];
            return count > 0 ? <div key={outcome}><dt>{label}</dt><dd>{count}</dd></div> : null;
          })}
        </dl>
        {output && <button className="astral-pill" type="button" onClick={saveStageReceipt}>Yerel yanıt adımlarını indir</button>}
        <p>Süre özetleri en fazla son {turns.sample_limit} uygun örneği kapsar.
          Ollama süreleri yalnızca tamamlanan isteklerde modelden gelen bildirimlerdir.
          {output && " Yerel gönderim, tarayıcıda görünmeyi veya hoparlörden duyulmayı doğrulamaz."}
          Ses tanıma, anlamlı ilk cümle, hoparlör ve toplam konuşma gecikmesi burada ölçülmez.</p>
      </> : <p>Bu kurulumda izlenen yerel sohbet yolu yok.</p>}
    </div>}
  </>;
}
