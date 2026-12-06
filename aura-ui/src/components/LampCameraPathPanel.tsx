import { useEffect, useMemo, useRef, useState } from "react";
import { createLocalMotionTimeline, INITIAL_MOTION } from "../spatial/localMotionTimeline";
import { LAMP_CAMERA_DURATION, prepareLampCameraPath } from "./lampCameraPath";
import type { LampSceneState } from "./lampDesign";

function CameraPathPreview({ design }: { design: LampSceneState }) {
  const preview = useMemo(() => prepareLampCameraPath(design), [design]);
  const [pose, setPose] = useState(INITIAL_MOTION);
  const [reduced, setReduced] = useState(true);
  const [saveFailed, setSaveFailed] = useState(false);
  const path = useRef<ReturnType<typeof createLocalMotionTimeline> | null>(null);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timeline = createLocalMotionTimeline({
      now: () => performance.now(),
      request: callback => window.requestAnimationFrame(callback),
      cancel: id => window.cancelAnimationFrame(id),
    }, LAMP_CAMERA_DURATION, setPose);
    path.current = timeline;
    const visibility = () => { if (document.hidden) timeline.pause(); };
    const preference = () => { setReduced(query.matches); if (query.matches) timeline.pause(); };
    preference();
    query.addEventListener("change", preference);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      timeline.dispose();
      path.current = null;
      query.removeEventListener("change", preference);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  const paths = preview.preview(pose.positionMs);
  function save() {
    if (!path.current || document.hidden) return;
    setSaveFailed(false);
    try {
      const anchor = document.createElement("a");
      const url = URL.createObjectURL(new Blob([preview.serialize()], { type: "application/json" }));
      anchor.href = url;
      anchor.download = "aura-lamba-kamera-yolu.json";
      try { document.body.append(anchor); anchor.click(); }
      finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    } catch { setSaveFailed(true); }
  }
  return <section aria-label="Kamera yolu önizlemesi">
    <svg viewBox="0 0 300 190" role="img" aria-label="Kameranın gördüğü masa lambası tel kafesi">
      {paths?.map(({ path, color }, i) => <path key={i} d={path} fill="none" stroke={color} strokeWidth="1.25" />)}
    </svg>
    <p>Yalnız bu önizlemenin kamerası hareket eder. 3B model ve ana görünüm değişmez.</p>
    <button className="astral-pill" type="button" disabled={reduced || pose.playing} onClick={() => {
      if (!document.hidden && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) path.current?.play();
    }}>Kamera yolunu oynat</button>
    <button className="astral-pill" type="button" disabled={!pose.playing} onClick={() => path.current?.pause()}>Duraklat</button>
    {reduced && <p>Hareket azaltma açıkken kareleri zaman çizgisinden inceleyebilirsin.</p>}
    <label className="block">Kamera zamanı
      <input type="range" min={0} max={LAMP_CAMERA_DURATION} step={1} value={pose.positionMs}
        aria-valuetext={(pose.positionMs / 1000).toLocaleString("tr-TR") + " saniye"}
        onChange={event => path.current?.seek(event.currentTarget.valueAsNumber)} />
    </label>
    <button className="astral-pill" type="button" onClick={save}>Kamera yolunu JSON olarak indir</button>
    {saveFailed && <p role="alert">Kamera yolu indirilemedi.</p>}
  </section>;
}

export default function LampCameraPathPanel({ design }: { design: LampSceneState }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Masa lambası: kamera yolu</summary>
    {open && <CameraPathPreview design={design} />}
  </details>;
}
