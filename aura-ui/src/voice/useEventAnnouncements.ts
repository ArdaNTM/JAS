import { useEffect, useRef, useState } from "react";
import { getResearchCompletionNotice, synthesizeLocalSpeech } from "../api/client";
import type { TaskEvent } from "../hooks/useTaskEvents";
import { approvalNotice, isVoiceQuietHour, operationalVoiceNotice, researchVoiceNotice, taskVoiceNotice, type OperationalNotice, type VoiceNotice } from "./eventAnnouncements";
import { OrderedAudioPlayback } from "./orderedAudioPlayback";

type AudioRun = { enabledSince: number; player: OrderedAudioPlayback; pending: AbortController | null;
  seen: Set<string>; lastStarted: number; ready: boolean; blocked: boolean; taskId: string | null;
  candidate: { notice: VoiceNotice; expires: number } | null };

export function useEventAnnouncements(taskId: string | null, events: TaskEvent[],
  awaitingApproval: boolean, blocked: boolean, operational: OperationalNotice | null) {
  const active = useRef<AudioRun | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [playing, setPlaying] = useState(false);
  const [research, setResearch] = useState<unknown>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const controller = new AbortController();
    async function poll() {
      if (!alive || !active.current) return;
      try {
        const response = await getResearchCompletionNotice(controller.signal);
        if (alive && !controller.signal.aborted) setResearch(response.notice);
      } catch {
        // This optional read must never interrupt regular voice operation.
      }
      if (alive) timer = window.setTimeout(() => void poll(), 5000);
    }
    let timer = window.setTimeout(() => void poll(), 1500);
    return () => { alive = false; controller.abort(); window.clearTimeout(timer); };
  }, [enabled]);


  function release() {
    const run = active.current;
    active.current = null;
    if (run) {
      run.pending?.abort();
      void run.player.close().catch(() => undefined);
    }
  }

  useEffect(() => {
    const mute = () => { release(); setEnabled(false); setPlaying(false); setFeedback(""); };
    window.addEventListener("aura:voice-mute", mute);
    return () => { window.removeEventListener("aura:voice-mute", mute); release(); };
  }, []);

  function toggle() {
    if (active.current) {
      release();
      setEnabled(false);
      setPlaying(false);
      setFeedback("");
      return;
    }
    const run: AudioRun = { enabledSince: Date.now(), player: new OrderedAudioPlayback(),
      pending: null, seen: new Set(), lastStarted: 0, ready: false, blocked, taskId, candidate: null };
    if (taskId && awaitingApproval) run.seen.add("approval:" + taskId);
    active.current = run;
    setEnabled(true);
    setFeedback("Sesli olay bildirimleri bu oturum için açık. Sessiz saatler: 22.00–08.00.");
    // Activate browser audio only inside the explicit opt-in gesture.
    void run.player.prepare().then(() => { if (active.current === run) run.ready = true; }).catch(() => {
      if (active.current !== run) return;
      release();
      setEnabled(false);
      setFeedback("Sesli bildirimler açılamadı.");
    });
  }

  useEffect(() => {
    const run = active.current;
    if (!run) return;
    if ((blocked || run.taskId !== taskId) && run.pending) {
      run.pending.abort();
      run.player.cancel();
      run.pending = null;
      setPlaying(false);
    }
    run.blocked = blocked;
    if (run.taskId !== taskId) run.candidate = null;
    run.taskId = taskId;
    const mark = (item: VoiceNotice | null) => {
      if (!item || run.seen.has(item.key)) return null;
      run.seen.add(item.key);
      if (run.seen.size > 200) run.seen.delete(run.seen.values().next().value!);
      return item;
    };
    const now = Date.now();
    const priority = taskId && awaitingApproval
      ? mark({ key: "approval:" + taskId, text: approvalNotice }) : null;
    const terminal = events.slice(-24).map(event => taskVoiceNotice(event, taskId, run.enabledSince, now))
      .map(mark).filter(item => item !== null).at(-1);
    const warning = mark(operationalVoiceNotice(operational, run.enabledSince, now));
    if (isVoiceQuietHour(new Date().getHours())) {
      run.candidate = null;
      return;
    }
    const completeResearch = mark(researchVoiceNotice(research, run.enabledSince, now));
    const next = priority ?? warning ?? completeResearch ?? terminal;
    // Keep at most one short-lived candidate while the current response ends.
    if (next) run.candidate = { notice: next, expires: now + 15_000 };
    const candidate = run.candidate;
    if (!candidate || !run.ready || blocked || run.pending || now - run.lastStarted < 30_000) return;
    run.candidate = null;
    if (candidate.expires < now || (candidate.notice.key.startsWith("approval:") && !awaitingApproval)) return;
    const notice = candidate.notice;
    const controller = new AbortController();
    run.pending = controller;
    run.lastStarted = now;
    const valid = () => active.current === run && !run.blocked && run.taskId === taskId && !controller.signal.aborted;
    setPlaying(true);
    void (async () => {
      try {
        const audio = await synthesizeLocalSpeech(notice.text, controller.signal);
        if (!valid()) return;
        const bytes = Uint8Array.from(atob(audio.audio_base64), character => character.charCodeAt(0));
        await run.player.enqueue(new Blob([bytes], { type: audio.mime_type }));
      } catch {
        if (valid()) setFeedback("Yerel ses bildirimi çalınamadı. Görsel durum görünmeye devam eder.");
      } finally {
        if (active.current === run && run.pending === controller) {
          run.pending = null;
          setPlaying(false);
        }
      }
    })();
  }, [taskId, events, awaitingApproval, blocked, operational, research]);

  return { enabled, feedback, playing, toggle };
}
