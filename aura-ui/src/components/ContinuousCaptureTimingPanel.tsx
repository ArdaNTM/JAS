import type { ContinuousCaptureTiming } from "../voice/useContinuousAuraVoice";

export default function ContinuousCaptureTimingPanel({ active, timing }: {
  active: boolean;
  timing: ContinuousCaptureTiming | null;
}) {
  if (!active || !timing) return null;
  const ms = (value: number) => `${Math.round(value)} ms`;
  return <details className="astral-status" aria-label="Sürekli dinlemede yerel ses tanıma süresi">
    <summary>Sürekli dinleme: son başarılı ölçüm</summary>
    <p>{timing.capture === "wav" ? "Yerel WAV yakalama" : "Önceki yerel kayıt yolu"} · {
      timing.selectedBy === "silence" ? "Duraklamada ayrılan parça" : "Süre sınırında ayrılan parça"}</p>
    <dl>
      <dt>Son algılanan sesten parçanın seçilmesine</dt><dd>{ms(timing.endDetectionMs)}</dd>
      <dt>Ses parçasını hazırlama</dt><dd>{ms(timing.recordingFinalizeMs)}</dd>
      <dt>Yerel ses tanıma isteği ve yanıtı</dt><dd>{ms(timing.localRecognitionRoundTripMs)}</dd>
      <dt>Son algılanan sesten metin sonucuna</dt><dd>{ms(timing.totalMs)}</dd>
    </dl>
    <p>İlk süre, önceki parça işlenirken oluşan beklemeyi de içerebilir. Ölçüm AURA yanıtını veya ilk duyulan sesi içermez.</p>
    <p>Yalnız bu dinleme oturumunun son ölçümü görünür. Ölçümde ses veya metin tutulmaz.</p>
  </details>;
}
