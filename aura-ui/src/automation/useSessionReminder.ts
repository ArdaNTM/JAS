import { useEffect, useRef, useState } from "react";
import type { ScheduleDraft } from "./localScheduleDraft";
import { startSessionReminder, type ReminderNotice } from "./sessionReminder";

export function useSessionReminder() {
  const stopRef = useRef<(() => void) | null>(null);
  const [next, setNext] = useState<ReminderNotice["occurrence"] | null>(null);
  const [notice, setNotice] = useState<ReminderNotice | null>(null);
  const [error, setError] = useState("");
  useEffect(() => () => { stopRef.current?.(); stopRef.current = null; }, []);

  function stop() {
    stopRef.current?.();
    stopRef.current = null;
    setNext(null);
    setNotice(null);
    setError("");
  }

  function start(draft: ScheduleDraft) {
    if (stopRef.current) return;
    setError("");
    setNotice(null);
    try {
      stopRef.current = startSessionReminder(draft, {
        next: setNext,
        deliver: setNotice,
        unavailable: () => {
          stopRef.current = null;
          setNext(null);
          setError("Saat doğrulanamadığı için hatırlatma durdu.");
        },
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Hatırlatma başlatılamadı.");
    }
  }

  return { next, notice, error, start, stop, dismiss: () => setNotice(null) };
}
