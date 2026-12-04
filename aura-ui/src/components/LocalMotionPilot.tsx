import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import "./local-motion-pilot.css";

const endpoint = "/api/evolution/local-motion";
type Action = "opt_in" | "reconcile" | "pause" | "reset";
type Status = { available: boolean; motion_mode: "system" | "reduce"; opted_in: boolean; revision: number };
type Control = {
  status: Status | null;
  busy: boolean;
  error: string;
  update: (action: Exclude<Action, "reconcile">) => void;
};

const MotionPilot = createContext<Control | null>(null);
const failMessage = "Yerel hareket tercihi güncellenemedi. Sayfayı yenileyip tekrar deneyin.";

async function request(signal: AbortSignal | undefined, action?: Action, revision?: number): Promise<Status | null> {
  const response = await fetch(endpoint, {
    method: action ? "POST" : "GET",
    cache: "no-store",
    credentials: "same-origin",
    signal,
    ...(action ? {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, expected_revision: revision }),
    } : {}),
  });
  if (!action && [401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error(failMessage);
  const data = await response.json() as Partial<Status> | null;
  if (!data || typeof data.available !== "boolean" || typeof data.opted_in !== "boolean"
      || (data.motion_mode !== "system" && data.motion_mode !== "reduce")
      || typeof data.revision !== "number" || !Number.isSafeInteger(data.revision) || data.revision < 0) {
    throw new Error(failMessage);
  }
  return data as Status;
}

export function LocalMotionPilotProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void request(controller.signal).then(result => {
      if (!controller.signal.aborted) setStatus(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(failMessage);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!status?.available || status.motion_mode !== "reduce") return;
    const root = document.documentElement;
    root.setAttribute("data-aura-local-motion", "reduce");
    return () => root.removeAttribute("data-aura-local-motion");
  }, [status?.available, status?.motion_mode]);

  useEffect(() => {
    if (!status?.available || !status.opted_in || status.motion_mode !== "system" || busy) return;
    const controller = new AbortController();
    const revision = status.revision;
    void request(controller.signal, "reconcile", revision).then(result => {
      if (!controller.signal.aborted) setStatus(result);
    }).catch(async () => {
      if (controller.signal.aborted) return;
      setError(failMessage);
      // Another app window may already have applied or reset it. Read only;
      // never replay an automatic POST against a newer revision here.
      try {
        const latest = await request(controller.signal);
        if (!controller.signal.aborted && latest && latest.revision !== revision) setStatus(latest);
      } catch {
        // Keep the last confirmed state and allow intentional reload/retry.
      }
    });
    return () => controller.abort();
  }, [status?.available, status?.opted_in, status?.motion_mode, status?.revision, busy]);

  const update = useCallback((action: Exclude<Action, "reconcile">) => {
    if (!status?.available || busy) return;
    setError("");
    setBusy(true);
    void request(undefined, action, status.revision).then(setStatus).catch(async () => {
      setError(failMessage);
      try {
        setStatus(await request(undefined));
      } catch {
        // Keep the last confirmed state and allow intentional reload/retry.
      }
    }).finally(() => setBusy(false));
  }, [busy, status]);

  return <MotionPilot.Provider value={{ status, busy, error, update }}>{children}</MotionPilot.Provider>;
}

export default function LocalMotionPilot() {
  const pilot = useContext(MotionPilot);
  const status = pilot?.status;
  if (!pilot || !status?.available) return null;
  const { update, busy, error } = pilot;
  const reduced = status.motion_mode === "reduce";
  return (
    <section className="space-y-2 rounded border border-cyan-900 p-3" aria-label="AURA arayüz hareketi">
      <h3 className="font-semibold text-cyan-200">AURA arayüz hareketi</h3>
      <p className="text-slate-400">
        Yalnızca AURA’nın dekoratif arayüzü etkilenir. Windows’un hareket ayarı ve 3B model kontrolleri değişmez.
      </p>
      <p role="status">{reduced ? "AURA’da azaltılmış hareket" : "Sistem tercihi"} · {status.opted_in ? "Otomasyon açık" : "Otomasyon kapalı"}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="astral-pill" disabled={busy}
          onClick={() => update(status.opted_in ? "pause" : "opt_in")}>
          {status.opted_in ? "Otomasyonu durdur" : "Hareket azaltmayı otomatik uygula"}
        </button>
        {(reduced || status.opted_in) && <button type="button" disabled={busy} className="astral-pill"
          onClick={() => update("reset")}>Sistem tercihine dön</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
