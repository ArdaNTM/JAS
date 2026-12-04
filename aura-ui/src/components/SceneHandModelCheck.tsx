import { useEffect, useRef, useState } from "react";
import { canVerifySceneHandModel, verifySceneHandModelAsset } from "../spatial/sceneHandModelAsset";

export default function SceneHandModelCheck() {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "match" | "rejected">("idle");
  const input = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);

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
