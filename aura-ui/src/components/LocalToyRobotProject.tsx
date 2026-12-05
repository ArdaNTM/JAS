import { useEffect, useRef, useState } from "react";
import { readToyRobotProject, serializeToyRobotProject, TOY_PROJECT_FILENAME, type ToyProjectRead } from "./toyRobotProject";
import { toyRobotTitle, type ToyRobotHistory } from "./toyRobotDesign";

const errors = {
  size: "Dosya boş veya 8 KB sınırını aşıyor.",
  invalid: "Bu dosya desteklenen oyuncak robot taslağı biçiminde değil.",
  "read-error": "Seçilen dosya okunamadı. Yeniden seçip deneyebilirsin.",
} as const;

export default function LocalToyRobotProject({ history, busy, onOpen }: {
  history: ToyRobotHistory | null;
  busy: boolean;
  onOpen: (next: ToyRobotHistory) => void;
}) {
  type Scope = { history: ToyRobotHistory | null; busy: boolean };
  const scope = useRef<Scope>({ history, busy });
  if (scope.current.history !== history || scope.current.busy !== busy) scope.current = { history, busy };
  const request = useRef(0);
  const [state, setState] = useState<{ scope: Scope; result: ToyProjectRead | "reading" | "download-error" } | null>(null);
  const result = state?.scope === scope.current ? state.result : null;
  useEffect(() => () => { request.current++; }, []);

  async function review(file: File | undefined) {
    const id = ++request.current;
    const active = scope.current;
    setState(null);
    if (!file || active.busy) return;
    setState({ scope: active, result: "reading" });
    const parsed = await readToyRobotProject(file);
    if (request.current === id && scope.current === active) setState({ scope: active, result: parsed });
  }

  function download() {
    if (!history || busy) return;
    const data = serializeToyRobotProject(history);
    if (!data) { setState({ scope: scope.current, result: "download-error" }); return; }
    try {
      const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = TOY_PROJECT_FILENAME;
      try {
        document.body.append(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch { setState({ scope: scope.current, result: "download-error" }); }
  }

  return <details className="astral-card">
    <summary>Düzenlenebilir robot taslağı</summary>
    <p>Dosya yalnızca robotun tasarımını ve geri alma geçmişini içerir. Sohbet veya ses içermez, sunucuya gönderilmez.</p>
    {history && <button className="astral-pill" type="button" disabled={busy} onClick={download}>Taslak dosyasını indir</button>}
    <label>Yerel robot taslağı dosyasını seç
      <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void review(file);
      }} />
    </label>
    {result === "reading" && <p role="status">Taslak dosyası okunuyor…</p>}
    {result === "download-error" && <p role="alert">Taslak dosyası indirilemedi.</p>}
    {result && typeof result !== "string" && (result.kind === "ready" ? <>
      <p role="status">{toyRobotTitle(result.history.current)}. Geri alma: {result.history.past.length}, yineleme: {result.history.future.length}.</p>
      {history && <p>Bu dosyayı açmak mevcut robot taslağının ve geçmişinin yerini alır.</p>}
      <button className="astral-pill" type="button" disabled={busy} onClick={() => {
        if (busy || state?.scope !== scope.current) return;
        ++request.current;
        setState(null);
        onOpen(result.history);
      }}>Bu taslağı aç</button>
      <button className="astral-pill" type="button" onClick={() => { ++request.current; setState(null); }}>Vazgeç</button>
    </> : <p role="alert">{errors[result.kind]}</p>)}
  </details>;
}
