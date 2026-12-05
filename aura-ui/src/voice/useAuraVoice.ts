import type { VoiceRecognitionEvidence } from "./reviewTranscript";
import { createSingleTranscriptWindow, measureSingleTranscript } from "./singleTranscriptTiming";
import { createSingleTranscriptJob } from "./singleTranscriptJob";
import { createSpectrumPublisher } from "./audioSpectrum";
import { useCallback, useEffect, useRef, useState } from "react";
import { transcribeLocalAudio } from "../api/client";

type RecognitionResultEvent = Event & {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: RecognitionResultEvent) => void) | null;
};
type RecognitionConstructor = new () => Recognition;
type VoiceState = "unavailable" | "idle" | "recording" | "transcribing" | "listening" | "error";

function getRecognitionConstructor(): RecognitionConstructor | null {
  const candidate = window as typeof window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

function normalizeDirective(transcript: string): string {
  const trimmed = transcript.trim();
  // Preserve wake-word compatibility, while ENTER remains explicit execution confirmation.
  return trimmed.replace(/^aura\b[\s,.:;!-]*/i, "").trim() || trimmed;
}

export function useAuraVoice(onDirective: (value: string, evidence: VoiceRecognitionEvidence) => void) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const [transcriptJob] = useState(createSingleTranscriptJob);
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
  const chunksRef = useRef<BlobPart[]>([]);
  const [state, setState] = useState<VoiceState>(() =>
    typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia
      ? "idle"
      : getRecognitionConstructor() ? "idle" : "unavailable",
  );
  const [message, setMessage] = useState("");
  const [amplitude, setAmplitude] = useState(0);

  const startBrowserFallback = useCallback(() => {
    const RecognitionApi = getRecognitionConstructor();
    if (!RecognitionApi) {
      setState("error");
      setMessage("SES TANIMA KULLANILAMIYOR — MİKROFON İZİNLERİNİ KONTROL EDİN");
      return;
    }
    const recognition = new RecognitionApi();
    recognitionRef.current = recognition;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "tr-TR";
    recognition.onstart = () => {
      setState("listening");
      setMessage("TARAYICI SES TANIMA YEDEĞİ — DİNLİYOR");
    };
    recognition.onerror = (event) => {
      setState("error");
      const browserErrors: Record<string, string> = {
        "not-allowed": "Mikrofon izni verilmedi.",
        "audio-capture": "Mikrofon bulunamadı veya kullanılamıyor.",
        "network": "Tarayıcı ses tanıma hizmetine bağlanamadı.",
        "no-speech": "Konuşma algılanmadı.",
        "service-not-allowed": "Tarayıcı ses tanıma hizmetine izin vermiyor.",
      };
      setMessage(browserErrors[event.error] ?? "Ses tanıma sırasında hata oluştu.");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setState((current) => current === "error" ? current : "idle");
    };
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) {
        onDirective(normalizeDirective(transcript), { kind: "browser-recognition" });
        setMessage("KONUŞMA METNİ İNCELEMEYE HAZIR");
      } else {
        setMessage("KONUŞMA ALGILANMADI");
      }
    };
    recognition.start();
  }, [onDirective]);

  const cancelTranscription = useCallback(() => {
    if (!transcriptJob.cancel()) return;
    setTiming(null);
    setState("idle");
    setMessage("Ses metni bekleme iptal edildi; yeni taslak oluşmadı.");
  }, [transcriptJob]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") {
      stoppedAt.current = performance.now();
      windowToken.current = timingWindow.token();
      recorderRef.current.stop();
      return;
    }
    recognitionRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, [timingWindow]);

  const start = useCallback(() => {
    stoppedAt.current = null;
    windowToken.current = null;
    setTiming(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined") {
      startBrowserFallback();
      return;
    }

    void navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      streamRef.current = stream;
      chunksRef.current = [];
      const preferredType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = preferredType
        ? new MediaRecorder(stream, { mimeType: preferredType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstart = () => {
        setState("recording");
        setMessage("YEREL KAYIT YAPILIYOR — BİTİNCE DURDUR'A BASIN");
      };
      recorder.onerror = () => {
        setState("error");
        setMessage("MİKROFON KAYDI BAŞARISIZ");
      };
      recorder.onstop = () => {
        const stopped = stoppedAt.current;
        const token = windowToken.current;
        stoppedAt.current = null;
        windowToken.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        if (!blob.size) {
          setState("error");
          setMessage("SES KAYDEDİLMEDİ");
          return;
        }
        setState("transcribing");
        setMessage("YEREL FASTER-WHISPER SESİ METNE DÖNÜŞTÜRÜYOR…");
        const attempt = transcriptJob.start();
        const prepared = performance.now();
        void transcribeLocalAudio(blob, attempt.signal).then((result) => {
          if (!attempt.current()) return;
          if (!result.text.trim()) {
            setState("idle");
            setMessage("KONUŞMA ALGILANMADI");
            return;
          }
          const completed = performance.now();
          onDirective(normalizeDirective(result.text), { kind: "local-faster-whisper", reportedLanguage: result.language });
          const measured = measureSingleTranscript(stopped, prepared, completed);
          setTiming(measured);
          if (token !== null && token === timingWindow.token()) {
            timingWindow.observe(token, measured);
            setTimingSummary(timingWindow.snapshot());
          }
          setState("idle");
          setMessage(`YEREL SES TANIMA HAZIR (${result.language}) — METNİ İNCELE`);
        }).catch((cause: unknown) => {
          if (!attempt.current()) return;
          // Do not silently start a second capture session after STOP. That made
          // the first STOP appear to be ignored when local STT was unavailable.
          setState("error");
          setMessage(
            cause instanceof Error
              ? `YEREL SES TANIMA BAŞARISIZ: ${cause.message} — YENİDEN DENEMEK İÇİN SES'E BASIN`
              : "YEREL SES TANIMA KULLANILAMIYOR — YENİDEN DENEMEK İÇİN SES'E BASIN",
          );
        }).finally(attempt.finish);
      };
      recorder.start();
    }).catch((cause: unknown) => {
      setState("error");
      setMessage(cause instanceof Error ? `MİKROFON HATASI: ${cause.message}` : "MİKROFONA ERİŞİLEMEDİ");
    });
  }, [onDirective, startBrowserFallback, timingWindow, transcriptJob]);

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
    transcriptJob.cancel();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state === "recording") recorder.stop();
    }
    chunksRef.current = [];
    recognitionRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, [transcriptJob]);

  const available = typeof navigator !== "undefined" &&
    (!!navigator.mediaDevices?.getUserMedia || getRecognitionConstructor() !== null);

  return { available, amplitude, message, start, state, stop, cancelTranscription, timing, timingSummary, enableTimingSummary, resetTimingSummary };
}
