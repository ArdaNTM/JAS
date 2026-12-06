import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { decorativeTurntableFrame, TURNTABLE_DURATION_MS } from "../spatial/decorativeTurntable";
import { createLocalMotionTimeline, INITIAL_MOTION, type MotionSnapshot } from "../spatial/localMotionTimeline";

const timeLabel = (positionMs: number) => (positionMs / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 3 });
const colors = ["#55b6da", "#ffd266", "#9d8aff"];

export function TurntablePose({ snapshot }: { snapshot: MotionSnapshot }) {
  const frame = decorativeTurntableFrame(snapshot.positionMs);
  if (!frame) return null;
  return <>
    <svg viewBox="90 45 140 110" width="224" height="176" role="img" aria-label="Döner tablanın üç boyutlu tel kafesi">
      {frame.wireframes.map((path, index) => <path key={frame.parts[index].label} d={path}
        fill="none" stroke={colors[index]} strokeWidth=".65" />)}
    </svg>
    <p>{timeLabel(snapshot.positionMs)} sn · Dönüş: {Math.round(frame.yawDegrees)}°</p>
  </>;
}

export function TurntableControls({ snapshot, enabled, play, pause, seek }: {
  snapshot: MotionSnapshot; enabled: boolean;
  play: () => void; pause: () => void; seek: (ms: number) => void;
}) {
  return <fieldset disabled={!enabled}>
    <legend>Bir saniyelik dönüşü incele</legend>
    <button type="button" className="astral-pill" disabled={snapshot.playing} onClick={play}>
      {snapshot.positionMs === TURNTABLE_DURATION_MS ? "Baştan oynat" : "Oynat"}
    </button>
    <button type="button" className="astral-pill" disabled={!snapshot.playing} onClick={pause}>Duraklat</button>
    <label className="block">Zaman çizgisi
      <input type="range" min="0" max={TURNTABLE_DURATION_MS} step="1" value={snapshot.positionMs}
        aria-valuetext={timeLabel(snapshot.positionMs) + " saniye"}
        onChange={event => seek(event.currentTarget.valueAsNumber)} />
    </label>
    <button type="button" className="astral-pill" onClick={() => seek(500)}>Orta kareye git</button>
  </fieldset>;
}

function TurntablePreview({ blocked }: { blocked: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const [snapshot, setSnapshot] = useState(INITIAL_MOTION);
  const timeline = useRef<ReturnType<typeof createLocalMotionTimeline> | null>(null);
  useLayoutEffect(() => {
    const controller = createLocalMotionTimeline({
      now: () => performance.now(),
      request: frame => window.requestAnimationFrame(frame),
      cancel: id => window.cancelAnimationFrame(id),
    }, TURNTABLE_DURATION_MS, setSnapshot);
    timeline.current = controller;
    const visibility = () => { if (document.hidden) controller.pause(); };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller.dispose();
      timeline.current = null;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  const enabled = visible && !blocked;
  useLayoutEffect(() => {
    if (!enabled) timeline.current?.pause();
  }, [enabled]);

  return <>
    <TurntablePose snapshot={snapshot} />
    <TurntableControls snapshot={snapshot} enabled={enabled}
      play={() => { if (!document.hidden && enabled) timeline.current?.play(); }}
      pause={() => timeline.current?.pause()}
      seek={ms => { if (enabled) timeline.current?.seek(ms); }} />
  </>;
}

export default function LocalDecorativeTurntable({ blocked = false }: { blocked?: boolean }) {
  const [open, setOpen] = useState(false);
  return <details className="astral-card" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Dekoratif döner tabla: hareket önizlemesi</summary>
    {open && <TurntablePreview blocked={blocked} />}
  </details>;
}
