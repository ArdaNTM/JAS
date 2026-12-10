import { useEffect, useState } from "react";
import { getVoiceReadiness, type VoiceReadiness } from "./api/client";
import DeferredVoiceDiagnostics, { DeferredLocalTtsBenchmark, DeferredAcousticTurnTrace } from "./components/DeferredVoiceDiagnostics";
import type { useFullDuplexAura } from "./voice/useFullDuplexAura";
import type { AcousticTurnTrace } from "./voice/acousticTurnTrace";
import type { ConversationReplyTiming } from "./voice/conversationReplyTiming";
import { acousticTimingReceipt, downloadAcousticTimingReceipt } from "./voice/acousticTimingReceipt";

function AcousticTimingReceiptButton({ timing }: { timing: ConversationReplyTiming }) {
  const [failedTiming, setFailedTiming] = useState<ConversationReplyTiming | null>(null);
  const receipt = acousticTimingReceipt(timing);
  if (!receipt) return null;
  return <div className="mt-2">
    <button type="button" className="astral-pill" onClick={() => {
      try {
        downloadAcousticTimingReceipt(receipt);
        setFailedTiming(null);
      } catch {
        setFailedTiming(timing);
      }
    }}>Yerel ses ölçümünü indir</button>
    <p>Dosyada yalnızca süreler bulunur. Ses, konuşma metni ve oturum kimliği bulunmaz.</p>
    {failedTiming === timing && <p role="status">Yerel ses ölçümü indirilemedi.</p>}
  </div>;
}


type FullDuplexController = ReturnType<typeof useFullDuplexAura>;

export default function FullDuplexPanel({ voice, goal, replayActive = false, conversationStartBlocked = false, replyTiming = null, turnTrace = null, outputEnabled = true, persistentCaptureStop = false }: {
  voice: FullDuplexController; goal: string; replayActive?: boolean; conversationStartBlocked?: boolean; replyTiming?: ConversationReplyTiming | null; turnTrace?: AcousticTurnTrace | null; outputEnabled?: boolean; persistentCaptureStop?: boolean;
}) {
  const [visionConsent, setVisionConsent] = useState(false);
  const [readiness, setReadiness] = useState<VoiceReadiness | null>(null);
  const [readinessBusy, setReadinessBusy] = useState(false);
  const [readinessError, setReadinessError] = useState(false);
  const [wakeConsent, setWakeConsent] = useState(false);
  useEffect(() => {
    if (!voice.active && !voice.starting) setWakeConsent(false);
  }, [persistentCaptureStop, voice.active, voice.starting]);
  const wakeOption: false | "sherpa" | "transcript" = readiness?.sherpa_onnx.available ? "sherpa"
    : readiness?.full_duplex_available && !readiness.sherpa_onnx.enabled ? "transcript" : false;
  async function checkReadiness() {
    setReadinessBusy(true);
    setReadinessError(false);
    setWakeConsent(false);
    try { setReadiness(await getVoiceReadiness()); }
    catch { setReadiness(null); setReadinessError(true); }
    finally { setReadinessBusy(false); }
  }


  async function readScreen() {
    if (!visionConsent) return;
    const approved = window.confirm(
      "AURA mevcut masaüstü ekranının görüntüsünü yerel görsel sağlayıcıya gönderecek. Ekranda hassas bilgi bulunabilir. Devam edilsin mi?",
    );
    if (!approved) return;
    setVisionConsent(false);
    await voice.describeScreen();
  }

  function startConversation(confirmedHeadset = false) {
    if (voice.active || voice.starting || !voice.eventConnected || conversationStartBlocked || replayActive) return;
    const message = confirmedHeadset
      ? "Yalnız kulaklıkla kullan. Konuşma benzeri bir ses AURA’nın yanıtını kesebilir. Keserken duyulan sözler kullanılmaz. Yeni bir soru için Hey AURA diye başla. Mikrofon açık kalır ve ses bu cihazda işlenir. Başlatılsın mı?"
      : "Mikrofon bu oturumda açık kalır. Konuşman yalnız yerel sohbete gider; görev çalışmaz. Başlatılsın mı?";
    if (!window.confirm(message)) return;
    setWakeConsent(false);
    if (confirmedHeadset) void voice.start(false, true, true);
    else void voice.start(false, true);
  }

  function startAcousticConversation() {
    if (voice.active || voice.starting || !voice.eventConnected || conversationStartBlocked || replayActive
      || !outputEnabled || readiness?.local_acoustic_conversation_available !== true) return;
    if (!window.confirm("Kulaklıkla kullan. Mikrofon bu oturumda yerelde açık kalır. Yalnız Hey AURA’dan sonra tamamlanan cümle sohbet olarak gönderilir; görev çalışmaz. Başlatılsın mı?")) return;
    setWakeConsent(false);
    void voice.startAcousticConversation();
  }

  const firstPlayback = replyTiming?.acoustic?.observedFirstPlayback ?? replyTiming?.acoustic?.qualifiedFirstPlayback;
  return (
    <section className="mx-auto mt-6 w-full max-w-5xl rounded border border-cyan-950/80 bg-slate-950/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[9px] font-bold tracking-[.25em] text-cyan-500">KARŞILIKLI SES VE ALGILAMA</div>
          <div className="mt-1 text-xs text-cyan-100">
            {voice.active ? (voice.speaking ? (voice.conversationActive ? "AURA KONUŞUYOR — İSTERSEN SESİ KES" : "AURA KONUŞUYOR — ARAYA GİREBİLİRSİN")
              : voice.conversationActive ? "KARŞILIKLI SOHBET — MİKROFON AÇIK" : "MİKROFON DİNLİYOR") : voice.starting ? "SES OTURUMU HAZIRLANIYOR" : "OTURUM KAPALI"}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-[8px] tracking-wider ${voice.eventConnected ? "text-emerald-300" : "text-amber-300"}`}>
            Ses bağlantısı: {voice.eventConnected ? "bağlı" : "bekleniyor"}
          </span>
          {voice.active ? (
            <>
              <button type="button" onClick={() => void (voice.conversationActive ? voice.interruptAndListen() : voice.interrupt())} className="border border-amber-700 px-3 py-2 text-[9px] tracking-wider text-amber-200 hover:border-amber-300">
                {voice.conversationActive ? "Kes ve dinle" : "Sesi kes"}
              </button>
              {!persistentCaptureStop && <button type="button" onClick={() => { setWakeConsent(false); void voice.stop(); }} className="border border-red-900 px-3 py-2 text-[9px] tracking-wider text-red-300 hover:border-red-500">
                OTURUMU KAPAT
              </button>}
            </>
          ) : voice.starting ? (
            !persistentCaptureStop && <button type="button" onClick={() => { setWakeConsent(false); void voice.stop(); }} className="astral-pill">
              Başlatmayı iptal et
            </button>
          ) : (<>
            <button type="button" disabled={!voice.eventConnected || voice.starting || conversationStartBlocked || replayActive}
              onClick={() => startConversation()} className="astral-pill">Karşılıklı sohbet başlat</button>
            {readiness?.local_acoustic_conversation_available === true && (
              <button type="button" disabled={!voice.eventConnected || voice.starting || conversationStartBlocked || replayActive || !outputEnabled}
                onClick={startAcousticConversation} className="astral-pill">Hey AURA ile Türkçe sohbet başlat</button>
            )}
            <button type="button" disabled={!voice.eventConnected || voice.starting || conversationStartBlocked || replayActive}
              onClick={() => startConversation(true)} className="astral-pill">Kulaklıkla araya girme (deneme)</button>
            <button type="button" disabled={!voice.eventConnected || voice.starting || conversationStartBlocked || replayActive || (readiness?.sherpa_onnx.enabled && (!readiness.sherpa_onnx.available || !wakeConsent))}
              onClick={() => {
                if (voice.active || voice.starting || !voice.eventConnected || conversationStartBlocked || replayActive
                  || (readiness?.sherpa_onnx.enabled && (!readiness.sherpa_onnx.available || !wakeConsent))) return;
                const approved = wakeConsent ? wakeOption : false;
                setWakeConsent(false); void voice.start(approved);
              }} className="border border-cyan-700 px-3 py-2 text-[9px] font-bold tracking-wider text-cyan-200 hover:border-cyan-300 disabled:opacity-30">
              SES METNİNİ İNCELEME MODUNDA BAŞLAT
            </button>
          </>)}
        </div>
      </div>

      {!outputEnabled && <p role="status" className="mt-2 text-xs text-cyan-100">
        {voice.active
          ? "Yanıt sesi kapalı. Metin yanıtları devam eder. Mikrofonun durumu değişmedi."
          : "Yanıt sesi kapalı. Mikrofon kapalı."}
      </p>}
      <div role="status" aria-live="polite" className="mt-3 border-l border-cyan-800 pl-3 text-[10px] leading-5 text-slate-400">
        {voice.message}
      </div>
      <section className="mt-3 rounded border border-cyan-950 p-3" aria-label="Yerel ses hazırlığı">
        <button type="button" className="astral-pill" disabled={readinessBusy}
          onClick={() => void checkReadiness()}>{readinessBusy ? "Kontrol ediliyor…" : "Yerel ses hazırlığını kontrol et"}</button>
        {readinessError && <p role="status">Core ses durumu alınamadı. Mikrofon açılmadı.</p>}
        {readiness && <div className="mt-2 text-xs text-slate-300">
          <p>Türkçe Piper: {readiness.tts_readiness.turkish_config_validated && readiness.tts_readiness.registered
            ? "Yerel yapılandırma doğrulandı; gerçek ses çıkışı ayrıca denenmeli."
            : "Bu kurulumda doğrulanmış Türkçe Piper görünmüyor."}</p>
          {readiness.tts_readiness.provider === "piper" && readiness.tts_readiness.turkish_config_validated
            && readiness.tts_readiness.registered && <DeferredLocalTtsBenchmark disabled={voice.active || voice.starting || conversationStartBlocked || replayActive} />}
          <p>Uyandırma: {readiness.sherpa_onnx.available
            ? readiness.sherpa_onnx.asr_language === "tr-TR"
              ? "Yerel Türkçe akış profili yapılandırılmış. Uyandırma sözü: Hey AURA. Gerçek ses testi yapılmadı."
              : "Ayrı Sherpa profili yapılandırılmış; Türkçe akış profili değil."
            : readiness.sherpa_onnx.reason === "runtime_privacy_review_required"
              ? "Türkçe akış kapalı: çalışma zamanının gizlilik incelemesi tamamlanmadı."
              : readiness.sherpa_onnx.enabled ? "Sherpa etkin ama model, lisans veya uyumlu paket eksik."
            : readiness.full_duplex_available ? "Sherpa kapalı; yerel Hey AURA (metin tabanlı) seçilebilir."
            : "Core ses oturumu hazır değil."}</p>
          {wakeOption !== false && !voice.active && <label className="mt-2 flex gap-2">
            <input type="checkbox" checked={wakeConsent} onChange={event => setWakeConsent(event.currentTarget.checked)} />
            {wakeOption === "transcript"
              ? "Bu oturumda Hey AURA için mikrofonu ve yerel ses tanımayı kullan. Hey AURA de, algılandıktan sonra komutu söyle."
              : readiness.sherpa_onnx.asr_language === "tr-TR"
                ? "Bu oturumda Hey AURA ile yerel Türkçe ses tanımayı onaylıyorum. Metin yalnız incelemeye açılır."
                : "Bu oturumda Sherpa uyandırması için mikrofonu kullanmayı onaylıyorum."}
          </label>}
          {wakeOption === "transcript" && !voice.active && <p>Konuşma, yerel Core’da metne çevrildikten sonra eşleşir; ayrı akustik model değildir.</p>}
          {voice.transcriptWakeActive && <p>Hey AURA · Yerel metin eşleşmesi etkin (bu oturum için).</p>}
        </div>}
        {voice.active && voice.wakeDetected && <p role="status">Uyandırma kelimesi algılandı. Komut gönderilmedi.</p>}
      </section>
      <DeferredVoiceDiagnostics />
      {voice.active && voice.captureTiming && (
        <details className="mt-3 rounded border border-cyan-950 p-3 text-xs">
          <summary className="cursor-pointer">Son başarılı ses tanıma ölçümü</summary>
          <dl className="mt-2">
            <dt>Konuşma sonunu algılama</dt><dd>{Math.round(voice.captureTiming.endDetectionMs)} ms</dd>
            <dt>Kaydı kapatma ve hazırlama</dt><dd>{Math.round(voice.captureTiming.recordingFinalizeMs)} ms</dd>
            <dt>Yerel ses tanıma isteği ve yanıtı</dt><dd>{Math.round(voice.captureTiming.localRecognitionRoundTripMs)} ms</dd>
            <dt>Son algılanan sesten metne</dt><dd>{Math.round(voice.captureTiming.totalMs)} ms</dd>
          </dl>
          <p>Bu ölçüm AURA’nın yanıt süresini veya ilk sesini içermez. Süreler yalnızca bu oturumda görünür.</p>
        </details>
      )}
      {voice.active && voice.conversationActive && replyTiming && (
        <details className="mt-3 rounded border border-cyan-950 p-3 text-xs">
          <summary className="cursor-pointer">Son sesli sohbet yanıtının süreleri</summary>
          <dl className="mt-2">
            {replyTiming.acoustic && <>
              <dt>PCM'de konuşma sonunu ayıran sessizlik</dt><dd>{replyTiming.acoustic.quietTailMs} ms</dd>
              {replyTiming.acoustic.workletDeliveryMs !== undefined && <>
                <dt>Son ses paketinin tarayıcıya ulaşması (yaklaşık)</dt><dd>{Math.round(replyTiming.acoustic.workletDeliveryMs)} ms</dd>
              </>}
              <dt>Son PCM paketinin alınmasından tanınan metne</dt><dd>{Math.round(replyTiming.acoustic.finalFrameToTranscriptMs)} ms</dd>
              {replyTiming.acoustic.finalFrameQueueMs !== undefined
                && replyTiming.acoustic.finalPcmSentToTranscriptMs !== undefined && <>
                <dt>Son PCM paketinin gönderim sırasındaki beklemesi</dt><dd>{Math.round(replyTiming.acoustic.finalFrameQueueMs)} ms</dd>
                <dt>Son PCM isteği ve ses tanıma yanıtı</dt><dd>{Math.round(replyTiming.acoustic.finalPcmSentToTranscriptMs)} ms</dd>
              </>}
              {replyTiming.acoustic.transcriptToBrowserScheduleMs !== null && <>
                <dt>Tanınan metinden ilk sesin tarayıcıya verilmesine</dt><dd>{Math.round(replyTiming.acoustic.transcriptToBrowserScheduleMs)} ms</dd>
              </>}
              {firstPlayback && <>
                <dt>İlk ses isteğinden ilk ses paketinin tarayıcıya gelişine</dt>
                <dd>{Math.round(firstPlayback.requestToEventMs)} ms</dd>
                <dt>İlk ses paketinden tarayıcının oynatmayı kabul etmesine</dt>
                <dd>{Math.round(firstPlayback.eventToScheduleMs)} ms</dd>
                {firstPlayback.signalOffsetMs !== undefined && <>
                  <dt>İlk ses dosyasındaki belirgin sinyalin başlangıcı (yaklaşık)</dt>
                  <dd>{Math.round(firstPlayback.signalOffsetMs)} ms</dd>
                </>}
                {firstPlayback.skippedLeadInMs !== undefined && <>
                  <dt>İlk dosyanın başında atlanan kesin dijital sessizlik</dt>
                  <dd>{Math.round(firstPlayback.skippedLeadInMs)} ms</dd>
                </>}
                {firstPlayback.graphSignalMs !== undefined && <>
                  <dt>Planlanan başlangıçtan tarayıcı ses grafiğindeki belirgin sinyale</dt>
                  <dd>{Math.round(firstPlayback.graphSignalMs)} ms</dd>
                </>}
                {firstPlayback.plannedLeadMs !== undefined && <>
                  <dt>İlk planlanan ses başlangıcına kalan süre (ses saati)</dt>
                  <dd>{Math.round(firstPlayback.plannedLeadMs)} ms</dd>
                </>}
              </>}
              {replyTiming.acoustic.estimatedTailToScheduleMs !== null && <>
                <dt>{replyTiming.acoustic.workletDeliveryMs === undefined
                  ? "Son sesli bloktan oynatma sırasına (ses paketi aktarımı hariç)"
                  : "Son sesli bloktan oynatma sırasına (yaklaşık)"}</dt><dd>{Math.round(replyTiming.acoustic.estimatedTailToScheduleMs)} ms</dd>
              </>}
            </>}
            <dt>Tanıma sonrası ilk yanıt metni</dt><dd>{Math.round(replyTiming.firstTextMs)} ms</dd>
            {replyTiming.completedTextMs !== null && <>
              <dt>İlk metinden yanıtın tamamlanmasına</dt><dd>{Math.round(replyTiming.completedTextMs - replyTiming.firstTextMs)} ms</dd>
            </>}
            {replyTiming.firstSpeechDispatchMs !== null && <>
              <dt>Tanıma sonrası ilk seslendirme isteği</dt><dd>{Math.round(replyTiming.firstSpeechDispatchMs)} ms</dd>
            </>}
            {replyTiming.firstSpeechResponseMs !== null && replyTiming.firstSpeechDispatchMs !== null && <>
              <dt>İlk seslendirme isteği ile yerel sunucu yanıtı arası</dt><dd>{Math.round(replyTiming.firstSpeechResponseMs - replyTiming.firstSpeechDispatchMs)} ms</dd>
            </>}
          </dl>
          {firstPlayback && <p>Bu ayrım ilk ses parçası için tarayıcının oynatma zamanını ve varsa dosyadaki belirgin sinyali gösterir. Yanıtın tamamlandığını veya sesin duyulduğunu göstermez.</p>}
          <AcousticTimingReceiptButton timing={replyTiming} />
          <p>Bu değerler yalnızca bu oturumda görünür. İlk sesin duyulduğu anı ölçmez. Son sesli blok, 100 ms’lik ses paketlerinden belirlenir. Bu süre mikrofon ve hoparlör donanımını ölçmez.</p>
        </details>
      )}
      {voice.conversationActive && turnTrace && <DeferredAcousticTurnTrace trace={turnTrace} />}
      {voice.active && voice.browserAudioScheduling && (
        <details className="mt-3 rounded border border-cyan-950 p-3 text-xs">
          <summary className="cursor-pointer">Son ses parçasının tarayıcıdaki hazırlık süreleri</summary>
          <dl className="mt-2">
            {typeof voice.deliveryAudioPreparationMs === "number" && <>
              <dt>Gelen ses verisini hazırlama</dt><dd>{Math.round(voice.deliveryAudioPreparationMs)} ms</dd>
            </>}
            <dt>Oynatma kuyruğunda bekleme</dt><dd>{Math.round(voice.browserAudioScheduling.waitForPreviousMs)} ms</dd>
            <dt>Ses tamponunu hazırlama ve çözme</dt><dd>{Math.round(voice.browserAudioScheduling.prepareBufferMs)} ms</dd>
            <dt>{voice.browserAudioScheduling.acousticClock?.handoffRelativeToPlanMs === undefined
              ? "Hazır sesi tarayıcıya verme" : "Hazır sesi arayüzün devralması"}</dt>
            <dd>{Math.round(voice.browserAudioScheduling.scheduleBufferMs)} ms</dd>
            {voice.browserAudioScheduling.acousticClock && <>
              <dt>Planlanan ses başlangıcına kalan süre (ses saati)</dt>
              <dd>{Math.round(voice.browserAudioScheduling.acousticClock.plannedLeadMs)} ms</dd>
              {voice.browserAudioScheduling.acousticClock.handoffRelativeToPlanMs !== undefined && <>
                <dt>Arayüzün planlanan başlangıca göre devralması</dt>
                <dd>{Math.round(Math.abs(voice.browserAudioScheduling.acousticClock.handoffRelativeToPlanMs))} ms
                  {voice.browserAudioScheduling.acousticClock.handoffRelativeToPlanMs < 0 ? " önce" : " sonra"}</dd>
              </>}
            </>}
            {voice.browserAudioScheduling.estimatedSignalOffsetMs !== undefined && <>
              <dt>Ses dosyasında ilk belirgin sinyal (yaklaşık)</dt>
              <dd>{voice.browserAudioScheduling.estimatedSignalOffsetMs === null ? "Belirlenemedi"
                : `${Math.round(voice.browserAudioScheduling.estimatedSignalOffsetMs)} ms`}</dd>
            </>}
          </dl>
          <p>Bu değerler yalnızca bu oturumun son tarayıcı tarafından oynatmaya kabul edilen ses parçasına aittir. Hoparlörden ilk duyulan sesi veya tüm yanıt süresini ölçmez.</p>
        </details>
      )}
      {!voice.conversationActive && voice.transcript && (
        <div className="mt-3 rounded border border-cyan-950 p-3">
          <div className="text-[8px] tracking-[.2em] text-slate-500">SON STT TRANSKRİPSİYONU</div>
          <p className="mt-1 whitespace-pre-wrap text-xs text-cyan-100">{voice.transcript}</p>
          <p className="mt-2 text-[8px] text-slate-500">Metin önce incelemeye gelir. Komut alanına ekleme ve gönderme ayrı adımlardır.</p>
        </div>
      )}

      <div className="mt-4 rounded border border-cyan-900/70 bg-black/20 p-3">
        <div className="text-[9px] font-bold tracking-[.2em] text-cyan-500">GOVERNED AUTONOMOUS RUN</div>
        <p className="mt-1 text-[10px] leading-5 text-slate-400">Bu düğme komutu yalnızca açık kullanıcı tıklamasıyla backend Governor'a gönderir. Çalıştırma devre dışıysa veya izin listesi yoksa backend isteği reddeder; UI hiçbir aracı doğrudan çağırmaz.</p>
        <button
          type="button"
          disabled={!goal.trim() || voice.busy || voice.autonomyState === "running" || voice.autonomyState === "starting"}
          onClick={() => {
            const approved = window.confirm("Bu direktifi AURA'nın yönetilen otonom döngüsünde çalıştırmak istiyor musunuz? Yürütme yalnızca Kernel Permission Engine ve MCP Gateway yetkileri dahilinde yapılır.");
            if (approved) void voice.runGovernedGoal(goal);
          }}
          className="mt-2 border border-amber-800 px-3 py-2 text-[9px] font-bold tracking-wider text-amber-200 disabled:opacity-30"
        >
          {voice.autonomyState === "running" || voice.autonomyState === "starting" ? "GOVERNOR ÇALIŞIYOR…" : "GOVERNOR İLE ÇALIŞTIR"}
        </button>
        {voice.autonomyResult && <p className="mt-2 whitespace-pre-wrap break-words text-[10px] leading-5 text-cyan-100">{voice.autonomyResult}</p>}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="rounded border border-cyan-950/70 p-3">
          <div className="text-[9px] font-bold tracking-[.2em] text-cyan-600">KONTROLLÜ EKRAN ALGILAMA</div>
          <label className="mt-2 flex items-start gap-2 text-[10px] leading-5 text-slate-400">
            <input type="checkbox" checked={visionConsent} onChange={(event) => setVisionConsent(event.target.checked)} className="mt-1 accent-cyan-500" />
            Bu istekte masaüstü ekran görüntüsünün yerel görsel sağlayıcı tarafından analiz edilmesine izin veriyorum.
          </label>
          <button type="button" disabled={!visionConsent} onClick={() => void readScreen()} className="mt-2 border border-cyan-800 px-3 py-2 text-[9px] tracking-wider text-cyan-200 disabled:opacity-30">
            EKRANI OKU
          </button>
          {voice.vision && (
            <div className="mt-3 max-h-40 overflow-auto rounded bg-black/30 p-2">
              <div className="text-[8px] tracking-wider text-slate-500">GÖRSEL SAĞLAYICI ÇIKTISI · GÜVENİLMEYEN BAĞLAM</div>
              <p className="mt-1 whitespace-pre-wrap text-[10px] leading-5 text-cyan-100">{voice.vision.description}</p>
              <button type="button" disabled={!voice.active || !outputEnabled} onClick={() => void voice.speakNotice(voice.vision!.description.slice(0, 1500))} className="mt-2 text-[9px] text-cyan-500 hover:text-cyan-200 disabled:opacity-30">
                SONUCU SESLENDİR
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="text-[9px] font-bold tracking-[.2em] text-cyan-600">PROAKTİF BİLDİRİMLER</div>
        {voice.notices.length === 0 ? (
          <p className="mt-2 text-[10px] text-slate-600">Henüz yeni bildirim yok. Backend sessiz saat ve bütçe kurallarını uygular.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {voice.notices.map((notice) => (
              <li key={notice.id} className="flex flex-wrap items-start justify-between gap-3 rounded border border-cyan-950/70 bg-black/20 p-3">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap text-xs text-cyan-100">{notice.message}</p>
                  <time className="mt-1 block text-[8px] text-slate-600" dateTime={notice.timestamp}>{new Date(notice.timestamp).toLocaleString()}</time>
                </div>
                <button type="button" disabled={!voice.active || !outputEnabled} onClick={() => void voice.speakNotice(notice.message)} className="text-[9px] tracking-wider text-cyan-500 hover:text-cyan-200 disabled:opacity-30">
                  SESLENDİR
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
