import { useEffect, useRef, useState } from "react";
import { checkLocalHandRuntime } from "../spatial/checkLocalHandRuntime";
import { canVerifySceneHandModel, verifySceneHandModelAsset } from "../spatial/sceneHandModelAsset";

export default function SceneHandModelCheck() {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "match" | "rejected">("idle");
  const input = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const runtimeRun = useRef<AbortController | null>(null);
  const [runtimeState, setRuntimeState] = useState<"idle" | "checking" | "ready" | "unavailable">("idle");
  useEffect(() => () => { run.current++; runtimeRun.current?.abort(); }, []);

  async function checkWorker() {
    runtimeRun.current?.abort();
    const request = new AbortController();
    runtimeRun.current = request;
    setRuntimeState("checking");
    const ready = await checkLocalHandRuntime(request.signal);
    if (!request.signal.aborted && runtimeRun.current === request) {
      setRuntimeState(ready ? "ready" : "unavailable");
    }
  }

  function cancelWorker() {
    runtimeRun.current?.abort();
    runtimeRun.current = null;
    setRuntimeState("idle");
  }

  function reset(next: File | null) {
    run.current++;
    setFile(next);
    setState(next && !canVerifySceneHandModel(next.name, next.size) ? "rejected" : "idle");
  }
  async function check() {
    if (!file || state === "checking") return;
    const generation = ++run.current;
    setState("checking");
    try {
      const match = await verifySceneHandModelAsset(file);
      if (run.current === generation) setState(match ? "match" : "rejected");
    } catch { if (run.current === generation) setState("rejected"); }
  }

  return <section aria-label="Yerel el modeli dosyası" className="space-y-2 p-2 text-xs">
    <p>Yerel el modeli çalışma kontrolü kamerayı açmaz; yalnızca boş bir test girdisi kullanır.</p>
    <button className="astral-pill" type="button" disabled={runtimeState === "checking"}
      onClick={() => void checkWorker()}>El modeli çalışıyor mu?</button>
    {runtimeState === "checking" && <button className="astral-pill ml-2" type="button" onClick={cancelWorker}>İptal</button>}
    {runtimeState !== "idle" && <p role="status">{runtimeState === "checking" ? "Yerel model sınanıyor."
      : runtimeState === "ready" ? "İki el modeli yerelde çalıştı. Kamera ve hareket kontrolü başlatılmadı."
      : "Yerel çalışma paketi eksik veya bu tarayıcıda başlatılamadı."}</p>}
    <p>El takibi modeli için yalnızca yerel dosya doğrulaması. Dosya gönderilmez ve el takibi başlatılmaz.</p>
    <label className="block">Model dosyası <input ref={input} type="file" accept=".task" className="ml-2"
      onChange={event => reset(event.currentTarget.files?.[0] ?? null)} /></label>
    <button className="astral-pill" type="button" disabled={!file || !canVerifySceneHandModel(file.name, file.size)
        || state === "checking"} onClick={() => void check()}>Yerelde doğrula</button>
    {file && <button className="astral-pill ml-2" type="button" onClick={() => {
      if (input.current) input.current.value = "";
      reset(null);
    }}>Temizle</button>}
    {state !== "idle" && <p role="status">{state === "checking" ? "Dosya doğrulanıyor."
      : state === "match" ? "Dosya, sabitlenmiş MediaPipe Hand Landmarker v1 ile eşleşti. El takibi çalıştırılmadı."
      : "Dosya, desteklenen model sürümüyle eşleşmedi veya okunamadı."}</p>}
  </section>;
}
