import { useState } from "react";
import { ACOUSTIC_TURN_EXPORT, ACOUSTIC_TURN_STAGES, ACOUSTIC_WAIT_STEPS, acousticFirstGraphWait, exportAcousticTurnTrace, traceOutcomeLabel,
} from "../voice/acousticTraceReceipt";
import type { AcousticTurnTrace } from "../voice/acousticTurnTrace";

const stageLabels = Object.fromEntries(ACOUSTIC_TURN_STAGES);
const waitLabels = Object.fromEntries(ACOUSTIC_WAIT_STEPS);
const ms = (value: number) => Math.round(value).toLocaleString("tr-TR") + " ms";

function download(trace: AcousticTurnTrace) {
  const blob = new Blob([JSON.stringify(exportAcousticTurnTrace(trace), null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = ACOUSTIC_TURN_EXPORT;
    document.body.appendChild(link);
    try { link.click(); }
    finally { link.remove(); }
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
}

/** Opt-in read/export; one current-room-local result, without any ambient capture. */
export default function LocalAcousticTurnTrace({ trace }: { trace: AcousticTurnTrace }) {
  const [failedTrace, setFailedTrace] = useState<AcousticTurnTrace>();
  const wait = acousticFirstGraphWait(trace);
  return <details className="mt-3 rounded border border-cyan-950 p-3 text-xs">
    <summary className="cursor-pointer">Son sesli turun aşamaları: {traceOutcomeLabel(trace.outcome)}</summary>
    <p className="mt-2">Yalnız görülen yazılım aşamaları listelenir. Hoparlörden ne duyulduğu ölçülmez.</p>
    <dl className="mt-2">
      <dt>Konuşma sonu için sessizlik eşiği</dt><dd>{ms(trace.silenceThresholdMs)}</dd>
      {trace.estimatedWorkletDeliveryMs !== undefined && <>
        <dt>Son ses paketinin tarayıcıya aktarımı (tahmini)</dt><dd>{ms(trace.estimatedWorkletDeliveryMs)}</dd>
      </>}
      <dt>Son paketten tanınan metne</dt><dd>{ms(trace.finalFrameToTranscriptMs)}</dd>
      <dt>Tanınan metinden isteğin kabulüne</dt><dd>{ms(trace.finalPcmToAcceptedMs)}</dd>
    </dl>
    <h4 className="mt-2">İlk sese hazırlıkta bekleme dağılımı</h4>
    {wait.largest && <p>En uzun ölçülen bölüm: {waitLabels[wait.largest.step]} ({ms(wait.largest.elapsedMs)}).</p>}
    <dl>{wait.rows.map(row => <div key={row.step}><dt>{waitLabels[row.step]}</dt><dd>{ms(row.elapsedMs)}</dd></div>)}</dl>
    <p>Bu dağılım yapılandırılmış sessizlik eşiğini ve varsa tahmini aktarımı kapsamaz. Modelin bitişi ve sunucu onayı
      ilk sesle paralel olabileceği için bu dağılıma eklenmez.</p>
    {trace.core && <>
      <h4 className="mt-2">Yerel çekirdeğin ilk metin ölçümü</h4>
      <dl>
        <dt>Çekirdek kabulünden model çağrısına</dt><dd>{ms(trace.core.admissionMs)}</dd>
        {trace.core.modelCheckMs !== undefined && <>
          <dt>Bunun içinde model kataloğu kontrolü</dt><dd>{ms(trace.core.modelCheckMs)}</dd>
        </>}
        <dt>Model çağrısından çekirdekteki ilk yanıta</dt><dd>{ms(trace.core.providerToFirstTextMs)}</dd>
      </dl>
      <p>Bu değerler ayrı bir saatten gelir ve tarayıcı sürelerine eklenmez.</p>
    </>}
    <h4 className="mt-2">Gözlenen olaylar</h4>
    <p>Aşağıdaki süreler isteğin kabulünden itibaren geçen süredir; birbirine eklenmez.</p>
    <dl>
      {trace.points.map(({stage, ms: time}) => <div key={stage}><dt>{stageLabels[stage]}</dt><dd>{ms(time)}</dd></div>)}
      <dt>Yerel turun sonucu kaydedildi</dt><dd>{ms(trace.totalAfterCaptureMs)}</dd>
    </dl>
    <button type="button" className="astral-pill mt-2" onClick={() => {
      try { download(trace); setFailedTrace(undefined); }
      catch { setFailedTrace(trace); }
    }}>Sesli tur aşamalarını indir</button>
    <p>Dosyada yalnızca sabit aşama adları ve süreler bulunur. Ses, konuşma metni ve oturum kimliği bulunmaz.</p>
    {failedTrace === trace && <p role="status">Sesli tur aşamaları indirilemedi.</p>}
  </details>;
}
