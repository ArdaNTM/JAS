import { boundedContinuousPcmSetup, createContinuousPcmClips, localContinuousPcmSupport, PCM_CLIP_SETUP_FAILED_TR, PCM_SETUP_TIMED_OUT_TR } from "./continuousPcmClip";
import { CONTINUOUS_CAPTURE_INTERRUPTED_TR, CONTINUOUS_PCM_PAUSED_TR, watchContinuousCapture } from "./continuousCaptureLifetime";
import { CONTINUOUS_RECORDING_MISMATCH_TR, CONTINUOUS_RECORDING_UNAVAILABLE_TR,
  localContinuousRecordingSupport, localRecordingMime } from "./localOneWayRecordingSupport";
import { createContinuousVoiceSessions } from "./continuousVoiceSession";
import { microphoneErrorTr } from "./voiceMessagesTr";
import { createSpectrumPublisher } from "./audioSpectrum";
import { useCallback, useEffect, useRef, useState } from "react";
import { transcribeLocalAudio } from "../api/client";

type TimedChunk = { at: number; blob: Blob };

export function useContinuousAuraVoice(onDirective: (value: string) => void) {
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const amplitudeRef = useRef(0);
  const [message, setMessage] = useState("SÜREKLİ DİNLEME KAPALI");
  const [processing, setProcessing] = useState(false);
  const [skipPiece, setSkipPiece] = useState<Readonly<{ skip: () => void }> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const onDirectiveRef = useRef(onDirective);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const releasePcmRef = useRef<(() => void) | null>(null);
  const unsubscribeCaptureRef = useRef<(() => void) | null>(null);
  const unsubscribePcmContextRef = useRef<(() => void) | null>(null);
  const pcmSetupRef = useRef<AbortController | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const chunksRef = useRef<TimedChunk[]>([]);
  const frameRef = useRef<number | null>(null);
  const speechStartRef = useRef<number | null>(null);
  const lastSpeechRef = useRef<number>(0);
  const waitForQuietRef = useRef<number | null>(null);
  const [sessions] = useState(createContinuousVoiceSessions);
  const noiseFloorRef = useRef(0.006);
  const lastTranscriptRef = useRef({ text: "", at: 0 });

  onDirectiveRef.current = onDirective;

  const releaseCapture = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    pcmSetupRef.current?.abort();
    pcmSetupRef.current = null;
    unsubscribeCaptureRef.current?.();
    unsubscribeCaptureRef.current = null;
    unsubscribePcmContextRef.current?.();
    unsubscribePcmContextRef.current = null;
    releasePcmRef.current?.();
    releasePcmRef.current = null;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder) {
      recorder.ondataavailable = null;
      // The browser may have stopped the recorder between the state read and stop().
      try { if (recorder.state !== "inactive") recorder.stop(); } catch { /* still release tracks */ }
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    void audioContextRef.current?.close().catch(() => undefined);
    audioContextRef.current = null;
    analyserRef.current = null;
    chunksRef.current = [];
    speechStartRef.current = null;
    waitForQuietRef.current = null;
  }, []);

  const stop = useCallback(() => {
    sessions.stop();
    releaseCapture();
    amplitudeRef.current = 0;
    setActive(false);
    setStarting(false);
    setProcessing(false);
    setSkipPiece(null);
    setProblem(null);
    setMessage("SÜREKLİ DİNLEME KAPALI — MİKROFON SERBEST BIRAKILDI");
  }, [sessions, releaseCapture]);

  const start = useCallback(async () => {
    const pcm = localContinuousPcmSupport();
    const support = pcm ? null : localContinuousRecordingSupport();
    const mediaDevices = pcm?.mediaDevices ?? support?.mediaDevices;
    if (!mediaDevices) {
      setProblem(CONTINUOUS_RECORDING_UNAVAILABLE_TR);
      return;
    }
    const session = sessions.start();
    if (!session) return;
    setStarting(true);
    setProblem(null);
    try {
      const pcmContext = pcm ? new pcm.Context() : null;
      const pcmRunning = () => {
        if (!session.current()) return false;
        if (pcmContext && pcmContext.state !== "running") {
          stop();
          setProblem(CONTINUOUS_PCM_PAUSED_TR);
          return false;
        }
        return true;
      };
      if (pcm && pcmContext) {
        audioContextRef.current = pcmContext;
        const setup = new AbortController();
        pcmSetupRef.current = setup;
        try {
          // No permission request or device track while the local graph is preparing.
          const result = await boundedContinuousPcmSetup(async () => {
            if (pcmContext.state === "suspended") await pcmContext.resume();
            if (setup.signal.aborted || !pcmRunning()) return false;
            const stateChanged = () => { pcmRunning(); };
            pcmContext.addEventListener("statechange", stateChanged);
            unsubscribePcmContextRef.current = () => pcmContext.removeEventListener("statechange", stateChanged);
            await pcmContext.audioWorklet.addModule(pcm.asset);
            return !setup.signal.aborted && pcmRunning();
          }, setup.signal);
          if (!session.current()) return;
          if (result === "timeout") { stop(); setProblem(PCM_SETUP_TIMED_OUT_TR); return; }
          if (result !== "ready" || !pcmRunning()) return;
        } catch {
          if (session.current()) { stop(); setProblem(PCM_CLIP_SETUP_FAILED_TR); }
          return;
        } finally {
          if (pcmSetupRef.current === setup) pcmSetupRef.current = null;
        }
      }
      const options = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } };
      const stream = await mediaDevices.getUserMedia(options);
      if (!session.current()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      if (!pcmRunning()) return;
      const audioContext = pcmContext ?? new AudioContext();
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      sourceRef.current = source;
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      let makeUtterance: (speechStartAt: number, endAt: number, now: number) => Blob | null;
      const interrupted = () => {
        stop();
        setProblem(CONTINUOUS_CAPTURE_INTERRUPTED_TR);
      };
      const stopIncompatibleCapture = () => {
        if (!session.current()) return;
        stop();
        setProblem(CONTINUOUS_RECORDING_MISMATCH_TR);
      };

      analyserRef.current = analyser;
      chunksRef.current = [];
      speechStartRef.current = null;
      lastSpeechRef.current = 0;
      waitForQuietRef.current = null;
      noiseFloorRef.current = 0.006;
      lastTranscriptRef.current = { text: "", at: 0 };
      if (pcm) {
        const clips = createContinuousPcmClips(audioContext.sampleRate);
        if (!clips) { stop(); setProblem(PCM_CLIP_SETUP_FAILED_TR); return; }
        try {
          const node = new pcm.Node(audioContext, "aura-continuous-pcm");
          releasePcmRef.current = () => {
            clips.clear();
            try { node.port.onmessage = null; node.port.close(); } catch { /* closed by host */ }
            try { node.disconnect(); } catch { /* detached by host */ }
          };
          const capture = watchContinuousCapture(node, stream.getAudioTracks(), session.current, interrupted, ["processorerror"]);
          unsubscribeCaptureRef.current = capture.unsubscribe;
          if (!capture.verifyLive()) return;
          node.port.onmessage = event => {
            if (pcmRunning()) clips.add(event.data, audioContext.currentTime * audioContext.sampleRate);
          };
          source.connect(node);
          // The worklet leaves all output samples at zero; never replay the mic.
          node.connect(audioContext.destination);
          if (!pcmRunning()) return;
          makeUtterance = (startAt, endAt, now) => {
            const frame = audioContext.currentTime * audioContext.sampleRate;
            const toFrame = (at: number) => frame + (at - now) * audioContext.sampleRate / 1000;
            return clips.clip(toFrame(startAt - 600), toFrame(endAt), toFrame(startAt));
          };
        } catch {
          if (session.current()) { stop(); setProblem(PCM_CLIP_SETUP_FAILED_TR); }
          return;
        }
      } else {
        if (!support) return;
        const recorder = new support.Recorder(stream, { mimeType: support.mimeType });
        recorderRef.current = recorder;
        if (!localRecordingMime(support.mimeType, recorder.mimeType, [])) { stopIncompatibleCapture(); return; }
        recorder.ondataavailable = (event) => {
          if (!session.current() || !event.data.size) return;
          if (!localRecordingMime(support.mimeType, recorder.mimeType, [event.data])) {
            stopIncompatibleCapture();
            return;
          }
          const at = performance.now();
          chunksRef.current.push({ at, blob: event.data });
          const cutoff = at - 9500;
          chunksRef.current = chunksRef.current.filter((chunk) => chunk.at >= cutoff);
        };
        const capture = watchContinuousCapture(recorder, stream.getAudioTracks(), session.current, interrupted);
        unsubscribeCaptureRef.current = capture.unsubscribe;
        if (!capture.verifyLive()) return;
        recorder.start(200);
        if (!session.current()) return;
        if (!localRecordingMime(support.mimeType, recorder.mimeType, [])) { stopIncompatibleCapture(); return; }
        makeUtterance = (startAt, endAt) => {
          const selected = chunksRef.current
            .filter((chunk) => chunk.at >= startAt - 600 && chunk.at <= endAt)
            .map((chunk) => chunk.blob);
          const format = localRecordingMime(support.mimeType, recorder.mimeType, selected);
          if (!format) { stopIncompatibleCapture(); return null; }
          // Legacy fallback: matching container metadata does not prove a decodable slice.
          return selected.length ? new Blob(selected, { type: format }) : null;
        };
      }

      setStarting(false);
      setActive(true);
      setMessage(pcm ? "Yerel WAV yakalama açık. Core yalnızca algılanan konuşma parçalarını alır."
        : "Önceki yerel kayıt yolu açık. Bazı kayıt parçaları çözümlenemeyebilir.");
      const samples = new Float32Array(analyser.fftSize);
      const publishSpectrum = createSpectrumPublisher(analyser, "microphone");
      const MIN_UTTERANCE_MS = 320;
      const END_SILENCE_MS = 650;
      const MAX_UTTERANCE_MS = 7500;
      const tick = () => {
        if (!pcmRunning() || !analyserRef.current) return;
        analyserRef.current.getFloatTimeDomainData(samples);
        publishSpectrum();
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const rms = Math.sqrt(energy / samples.length);
        amplitudeRef.current = Math.min(1, rms * 5);
        const now = performance.now();
        // Browser echo cancellation + adaptive noise floor reduce false VAD.
        // The transcript is still produced by the configured local STT
        // provider; this is not a trained keyword-spotting model.
        if (speechStartRef.current === null || rms < noiseFloorRef.current * 1.5) {
          noiseFloorRef.current = Math.max(0.003, Math.min(0.06,
            0.985 * noiseFloorRef.current + 0.015 * rms));
        }
        const configured = Number(import.meta.env.VITE_AURA_VAD_THRESHOLD);
        const threshold = Number.isFinite(configured) && configured > 0
          ? Math.max(0.008, Math.min(0.12, configured))
          : Math.max(0.012, Math.min(0.08, noiseFloorRef.current * 3.2));
        if (waitForQuietRef.current !== null) {
          if (rms >= threshold) waitForQuietRef.current = now;
          if (now - waitForQuietRef.current < END_SILENCE_MS) {
            frameRef.current = requestAnimationFrame(tick);
            return;
          }
          waitForQuietRef.current = null;
          setMessage("Yeni konuşma parçası bekleniyor.");
        }
        if (rms >= threshold) {
          if (speechStartRef.current === null) speechStartRef.current = now;
          lastSpeechRef.current = now;
        }
        if (
          speechStartRef.current !== null &&
          now - speechStartRef.current >= MIN_UTTERANCE_MS &&
          (now - lastSpeechRef.current >= END_SILENCE_MS ||
            now - speechStartRef.current >= MAX_UTTERANCE_MS) &&
          !session.busy()
        ) {
          const startAt = speechStartRef.current;
          const endAt = Math.min(now, lastSpeechRef.current + 450);
          speechStartRef.current = null;
          const blob = makeUtterance(startAt, endAt, now);
          if (!session.current()) return;
          if (blob?.size) {
            void session.recognize(signal => transcribeLocalAudio(blob, signal), {
              onStart: skip => {
                setSkipPiece({ skip: () => {
                  if (!skip()) return;
                  // Do not turn speech already in progress into a replacement request.
                  speechStartRef.current = null;
                  lastSpeechRef.current = 0;
                  waitForQuietRef.current = performance.now();
                  setSkipPiece(null);
                  setProcessing(false);
                  setMessage("Ses parçası atlandı. Kısa bir sessizlikten sonra dinleme sürecek.");
                } });
                setProcessing(true);
                setMessage("Konuşma algılandı. Yerel ses tanıma çalışıyor.");
              },
              onText: transcript => {
                if (transcript) {
                  const previous = lastTranscriptRef.current;
                  const normalized = transcript.toLocaleLowerCase("tr-TR");
                  if (previous.text !== normalized || performance.now() - previous.at > 2500) {
                    lastTranscriptRef.current = { text: normalized, at: performance.now() };
                    // Preserve the wake phrase: HUD alone decides if "AURA" exists.
                    onDirectiveRef.current(transcript);
                  }
                  setMessage("Yerel ses tanıma tamamlandı. Yeni komut bekleniyor.");
                } else {
                  setMessage("Konuşma algılandı ama metin oluşmadı. Dinleme sürüyor.");
                }
              },
              onFailure: reason => {
                if (reason === "timeout") {
                  speechStartRef.current = null;
                  lastSpeechRef.current = 0;
                  waitForQuietRef.current = performance.now();
                  setMessage("Yerel ses tanıma zaman aşımına uğradı. Kısa bir sessizlikten sonra dinleme sürecek.");
                } else {
                  setMessage("Ses çözümlenemedi. Dinleme sürüyor.");
                }
              },
              onSettled: () => { setProcessing(false); setSkipPiece(null); },
            });
          } else if (pcm) {
            setMessage("Ses parçası eksik kaldı. Yeniden söyleyebilir veya yazabilirsin.");
          }
          lastSpeechRef.current = 0;
        }
        frameRef.current = requestAnimationFrame(tick);
      };
      frameRef.current = requestAnimationFrame(tick);
    } catch (error) {
      if (!session.current()) return;
      stop();
      setProblem(microphoneErrorTr(error));
    }
  }, [sessions, stop]);

  useEffect(() => () => {
    sessions.stop();
    releaseCapture();
  }, [sessions, releaseCapture]);

  return { active, starting, processing, message, problem, start, stop, skipPiece, amplitudeRef };
}
