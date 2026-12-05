import { useEffect, useRef, useState } from "react";
import type { ToyArmId } from "./toyArmOperation";
import type { ToyRobotSceneState } from "./toyRobotDesign";

const parts = [
  ["toy.arm.left", "Sol kol"],
  ["toy.arm.right", "Sağ kol"],
] as const;

export default function ToyArmGlbExport({ target, sceneState }: { target: string; sceneState?: ToyRobotSceneState }) {
  const [busy, setBusy] = useState<ToyArmId | null>(null);
  const [failed, setFailed] = useState(false);
  const activeToken = useRef<object | null>(null);
  useEffect(() => () => { activeToken.current = null; }, []);

  async function download(id: ToyArmId) {
    if (activeToken.current) return;
    const token = {};
    activeToken.current = token;
    setBusy(id);
    setFailed(false);
    try {
      const { exportToyArmGlb, TOY_ARM_EXPORTS } = await import("./toyArmGlb");
      if (activeToken.current !== token) return;
      const bytes = await exportToyArmGlb(target, sceneState, id);
      if (activeToken.current !== token) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = TOY_ARM_EXPORTS[id].filename;
      try {
        document.body.append(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch {
      if (activeToken.current === token) setFailed(true);
    } finally {
      if (activeToken.current === token) {
        activeToken.current = null;
        setBusy(null);
      }
    }
  }

  return <details>
    <summary>Tek oyuncak kolunu dışa aktar</summary>
    <p>Yalnız seçilen kolun geometrisi, birleşik modeldeki ölçeği ve duruşuyla kopyalanır. Fiziksel ölçek ve üretim doğrulanmadı.</p>
    {parts.map(([id, label]) => <button key={id} type="button" className="astral-pill"
      disabled={busy !== null} onClick={() => void download(id)}>
      {busy === id ? label + " hazırlanıyor…" : label + " · GLB olarak indir"}
    </button>)}
    {failed && <p role="alert">Kolun GLB dosyası hazırlanamadı. Yeniden deneyebilirsin.</p>}
  </details>;
}
