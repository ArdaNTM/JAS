import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { applyLampProject, LAMP_PROJECT_FILENAME, readLampProject, serializeLampProject, type LampProjectRead } from "./lampProject";
import { lampDesignTitle, type LampDesign, type LampHistory } from "./lampDesign";

const errors = {
  size: "Dosya boş veya 1 KB sınırını aşıyor.",
  invalid: "Bu dosya desteklenen masa lambası taslağı biçiminde değil.",
  "read-error": "Seçilen dosya okunamadı. Yeniden seçip deneyebilirsin.",
} as const;
const useProjectCommit = import.meta.env.SSR ? useEffect : useLayoutEffect;

export default function LocalLampProject({ history, busy, onApply }: {
  history: LampHistory | null;
  busy: boolean;
  onApply: (design: LampDesign, expected: LampHistory | null) => void;
}) {
  type Scope = { history: LampHistory | null; busy: boolean };
  const scope = useRef<Scope | null>(null);
  const request = useRef(0);
  const [state, setState] = useState<{ scope: Scope; id: number; result: LampProjectRead | "reading" | "download-error" } | null>(null);
  useProjectCommit(() => {
    scope.current = { history, busy };
    return () => { scope.current = null; ++request.current; };
  }, [history, busy]);
  const result = state?.scope.history === history && state.scope.busy === busy && state.scope === scope.current
    ? state.result : null;

  async function review(file: File | undefined) {
    const id = ++request.current;
    const active = scope.current;
    setState(null);
    if (!file || !active || active.busy) return;
    setState({ scope: active, id, result: "reading" });
    const parsed = await readLampProject(file);
    if (request.current === id && scope.current === active) setState({ scope: active, id, result: parsed });
  }

  function download() {
    const active = scope.current;
    if (!active || active.busy || !active.history) return;
    const data = serializeLampProject(active.history.current);
    const failed = () => setState({ scope: active, id: ++request.current, result: "download-error" });
    if (!data) { failed(); return; }
    try {
      const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = LAMP_PROJECT_FILENAME;
      try { document.body.append(anchor); anchor.click(); }
      finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    } catch { failed(); }
  }

  return <details className="astral-card" onToggle={event => {
    if (!event.currentTarget.open) { ++request.current; setState(null); }
  }}>
    <summary>Düzenlenebilir masa lambası taslağı</summary>
    <p>Dosya yalnızca açık tasarımın ölçülerini, rengini, yüzeyini ve parça yerleşimini içerir; sohbet ve geçmiş içermez, sunucuya gönderilmez.</p>
    {history && <button className="astral-pill" type="button" disabled={busy} onClick={download}>Lamba taslağını indir</button>}
    <label>Yerel lamba taslağı dosyasını seç
      <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void review(file);
      }} />
    </label>
    {result === "reading" && <p role="status">Taslak dosyası okunuyor…</p>}
    {result === "download-error" && <p role="alert">Lamba taslağı indirilemedi.</p>}
    {result && typeof result !== "string" && (result.kind === "ready" ? <>
      <p role="status">{lampDesignTitle(result.design)}.</p>
      {history && <p>Uygularsan açık tasarım güncellenir; önceki tasarıma geri dönebilirsin.</p>}
      <button className="astral-pill" type="button" disabled={busy || (history !== null && applyLampProject(history, history, result.design) === history)} onClick={() => {
        const active = scope.current;
        if (!active || active.busy || state?.scope !== active || state.id !== request.current) return;
        ++request.current;
        setState(null);
        onApply(result.design, active.history);
      }}>Bu lamba taslağını uygula</button>
      <button className="astral-pill" type="button" onClick={() => { ++request.current; setState(null); }}>Vazgeç</button>
    </> : <p role="alert">{errors[result.kind]}</p>)}
  </details>;
}
