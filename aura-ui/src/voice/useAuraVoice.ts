import { localOneWayRecordingSupport, localRecordingMime, LOCAL_ONE_WAY_RECORDING_UNAVAILABLE } from "./localOneWayRecordingSupport";
import { createOneWayCaptureGate } from "./oneWayCaptureGate";
import { readLocalVoiceTurn } from "./localVoiceTurnAcceptance";
import { microphoneErrorTr, transcriptionErrorTr } from "./voiceMessagesTr";
import { createSingleTranscriptWindow, measureSingleTranscript } from "./singleTranscriptTiming";
import { createSingleTranscriptJob } from "./singleTranscriptJob";
import { createSpectrumPublisher } from "./audioSpectrum";
import { useCallback, useEffect, useRef, useState } from "react";
import { transcribeLocalAudio } from "../api/client";

type VoiceState = "unavailable" | "idle" | "starting" | "recording" | "transcribing" | "error";

function normalizeDirective(transcript: string): string {
  const trimmed = transcript.trim();
  // Preserve wake-word compatibility, while ENTER remains explicit execution confirmation.
  return trimmed.replace(/^aura\b[\s,.:;!-]*/i, "").trim() || trimmed;
}

export function useAuraVoice(onDirective: (value: string) => void) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [transcriptJob] = useState(createSingleTranscriptJob);
  const [localCapture] = useState(() => createOneWayCaptureGate<MediaRecorder>());
  const activeCapture = useRef<ReturnType<typeof localCapture.begin>>(null);
  const preparingCapture = useRef<ReturnType<typeof localCapture.begin>>(null);
  const stoppedAt = useRef<number | null>(null);
  const windowToken = useRef<number | null>(null);
  const [timingWindow] = useState(createSingleTranscriptWindow);
  const [timingSummary, setTimingSummary] = useState(timingWindow.snapshot);
  function enableTimingSummary(enabled: boolean) {
    timingWindow.setEnabled(enabled);
    setTimingSummary(timingWindow.snapshot());
  }
  function resetTimingSummary() {
    timingWindow.reset();
    setTimingSummary(timingWindow.snapshot());
  }
  const [timing, setTiming] = useState<ReturnType<typeof measureSingleTranscript>>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [state, setState] = useState<VoiceState>(() => localOneWayRecordingSupport() ? "idle" : "unavailable");
  const [message, setMessage] = useState("");
  const [amplitude, setAmplitude] = useState(0);

  const cancelTranscription = useCallback(() => {
    if (!transcriptJob.cancel()) return;
    setTiming(null);
    localCapture.invalidate();
    activeCapture.current = null;
    setState("idle");
    setMessage("Ses metni bekleme iptal edildi; yeni taslak oluşmadı.");
  }, [localCapture, transcriptJob]);

  const cancelStarting = useCallback(() => {
    const capture = preparingCapture.current;
    if (!capture?.current()) return;
    capture.finish();
    preparingCapture.current = null;
    activeCapture.current = null;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstart = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try { if (recorder.state === "recording") recorder.stop(); } catch { /* release tracks below */ }
    }
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach(track => track.stop());
    chunksRef.current = [];
    setState("idle");
    setMessage("Mikrofon açılışı iptal edildi. Kayıt gönderilmedi.");
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") {
      if (!activeCapture.current?.requestStop(recorderRef.current)) return;
      stoppedAt.current = performance.now();
      windowToken.current = timingWindow.token();
      recorderRef.current.stop();
      return;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, [timingWindow]);

  const start = useCallback(() => {
    const support = localOneWayRecordingSupport();
    if (!support) {
      setState("unavailable");
      setMessage(LOCAL_ONE_WAY_RECORDING_UNAVAILABLE);
      return;
    }
    const capture = localCapture.begin();
    if (!capture) return;
    activeCapture.current = capture;
    preparingCapture.current = capture;
    stoppedAt.current = null;
    windowToken.current = null;
    setTiming(null);
    setState("starting");
    setMessage("Mikrofon hazırlanıyor. İstersen iptal edebilirsin.");

    void support.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      if (!capture.current()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new support.Recorder(stream, { mimeType: support.mimeType });
      if (!capture.attach(recorder)) { stream.getTracks().forEach(track => track.stop()); return; }
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (capture.current() && recorderRef.current === recorder && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstart = () => {
        if (!capture.current() || recorderRef.current !== recorder) return;
        preparingCapture.current = null;
        setState("recording");
        setMessage("YEREL KAYIT YAPILIYOR — BİTİNCE DURDUR'A BASIN");
      };
      recorder.onerror = () => {
        if (!capture.current() || recorderRef.current !== recorder) return;
        capture.finish();
        preparingCapture.current = null;
        activeCapture.current = null;
        recorderRef.current = null;
        streamRef.current = null;
        chunksRef.current = [];
        stream.getTracks().forEach(track => track.stop());
        setState("error");
        setMessage("Mikrofon kaydı başarısız oldu. Yeniden deneyebilirsin.");
      };
      recorder.onstop = () => {
        if (!capture.current() || recorderRef.current !== recorder) return;
        preparingCapture.current = null;
        const submitted = capture.takeStop(recorder);
        const stopped = stoppedAt.current;
        const token = windowToken.current;
        stoppedAt.current = null;
        windowToken.current = null;
        const format = localRecordingMime(support.mimeType, recorder.mimeType, chunksRef.current);
        const blob = format ? new Blob(chunksRef.current, { type: format }) : null;
        chunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        if (!submitted || !blob?.size) {
          capture.finish();
          activeCapture.current = null;
          setState("error");
          setMessage(!submitted ? "Kayıt beklenmeden kapandı; ses tanımaya gönderilmedi."
            : !format ? "Kayıt biçimi AURA ile uyumlu değil; ses gönderilmedi. Metin yazabilirsin." : "Ses kaydedilmedi.");
          return;
        }
        setState("transcribing");
        setMessage("YEREL FASTER-WHISPER SESİ METNE DÖNÜŞTÜRÜYOR…");
        const attempt = transcriptJob.start();
        const prepared = performance.now();
        void transcribeLocalAudio(blob, attempt.signal).then((result) => {
          if (!attempt.current() || !capture.current()) return;
          const transcript = readLocalVoiceTurn(result.text);
          if (!transcript) {
            setState("idle");
            setMessage("KONUŞMA ALGILANMADI");
            return;
          }
          const completed = performance.now();
          onDirective(normalizeDirective(transcript));
          const measured = measureSingleTranscript(stopped, prepared, completed);
          setTiming(measured);
          if (token !== null && token === timingWindow.token()) {
            timingWindow.observe(token, measured);
            setTimingSummary(timingWindow.snapshot());
          }
          setState("idle");
          setMessage("Yerel ses tanıma hazır. Metni incele.");
        }).catch((cause: unknown) => {
          if (!attempt.current() || !capture.current()) return;
          // Do not silently start a second capture session after STOP. That made
          // the first STOP appear to be ignored when local STT was unavailable.
          setState("error");
          setMessage(transcriptionErrorTr(cause));
        }).finally(() => {
          attempt.finish();
          if (!capture.current()) return;
          capture.finish();
          activeCapture.current = null;
        });
      };
      recorder.start();
    }).catch((cause: unknown) => {
      if (!capture.current()) return;
      capture.finish();
      preparingCapture.current = null;
      activeCapture.current = null;
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      chunksRef.current = [];
      setState("error");
      setMessage(microphoneErrorTr(cause));
    });
  }, [localCapture, onDirective, timingWindow, transcriptJob]);

  useEffect(() => {
    if (state !== "recording" || !streamRef.current) {
      setAmplitude(0);
      return;
    }
    let context: AudioContext;
    try { context = new AudioContext(); } catch { setAmplitude(0); return; }
    const source = context.createMediaStreamSource(streamRef.current);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const publishSpectrum = createSpectrumPublisher(analyser, "microphone");
    let frame = 0;
    let last = 0;
    const animate = (now: number) => {
      if (now - last >= 50) {
        last = now;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
        setAmplitude(Math.min(1, rms * 5));
        publishSpectrum(now);
      }
      frame = requestAnimationFrame(animate);
    };
    void context.resume().catch(() => undefined);
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      source.disconnect(); analyser.disconnect();
      void context.close().catch(() => undefined);
    };
  }, [state]);

  useEffect(() => () => {
    localCapture.invalidate();
    preparingCapture.current = null;
    activeCapture.current = null;
    transcriptJob.cancel();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state === "recording") recorder.stop();
    }
    chunksRef.current = [];
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, [localCapture, transcriptJob]);

  const available = localOneWayRecordingSupport() !== null;

  return { available, amplitude, message: available ? message : LOCAL_ONE_WAY_RECORDING_UNAVAILABLE, start, state, stop, cancelStarting, cancelTranscription, timing, timingSummary, enableTimingSummary, resetTimingSummary };
}
