import { useEffect, useRef, useState } from "react";
import { toyArmMotion } from "./toyArmMotion";
import type { ToyArmId } from "./toyArmOperation";
import type { ToyRobotSceneState } from "./toyRobotDesign";

export default function ToyArmMotionPanel({ target, sceneState }: { target: string; sceneState?: ToyRobotSceneState }) {
  const [id, setId] = useState<ToyArmId>("toy.arm.right");
  const [end, setEnd] = useState(30);
  const [seconds, setSeconds] = useState(2);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const token = useRef<object | null>(null);
  useEffect(() => () => { token.current = null; }, []);
  const motion = toyArmMotion(target, sceneState, id, end, seconds);
  const angle = motion ? motion.start + (motion.end - motion.start) * position / 100 : null;
  async function download() {
    if (!motion || token.current) return;
    const pending = {};
    token.current = pending;
    setBusy(true); setFailed(false);
    try {
      const { exportToyArmAnimation } = await import("./toyArmAnimation");
      if (token.current !== pending) return;
      const bytes = await exportToyArmAnimation(target, sceneState, id, end, seconds);
      if (token.current !== pending) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "aura-temsili-robot-kol-hareketi.glb";
      try { document.body.append(anchor); anchor.click(); }
      finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    } catch { if (token.current === pending) setFailed(true); }
    finally { if (token.current === pending) { token.current = null; setBusy(false); } }
  }
  return <details onToggle={event => {
    if (!event.currentTarget.open) { token.current = null; setBusy(false); setFailed(false); }
  }}>
    <summary>Oyuncak kolu için hareket klibi</summary>
    <p>Mevcut duruştan bitiş açısına tek bir omuz hareketi oluştur. Modelin duruşu değişmez. Fizik veya motor benzetimi değildir.</p>
    <fieldset disabled={busy}>
      <legend>Hareketi ayarla</legend>
      <label>Hareket edecek kol <select value={id} onChange={event => { setId(event.currentTarget.value as ToyArmId); setPosition(0); }}>
        <option value="toy.arm.left">Sol kol</option><option value="toy.arm.right">Sağ kol</option>
      </select></label>
      <label>Bitiş açısı: {end}° <input type="range" min={0} max={60} value={end} onChange={event => setEnd(event.currentTarget.valueAsNumber)} /></label>
      <label>Klip süresi: {seconds} sn <input type="range" min={1} max={5} value={seconds} onChange={event => setSeconds(event.currentTarget.valueAsNumber)} /></label>
      <label>Zaman çizgisi: %{position} <input type="range" min={0} max={100} value={position} disabled={!motion} onChange={event => setPosition(event.currentTarget.valueAsNumber)} /></label>
    </fieldset>
    {motion && angle !== null ? <>
      <svg viewBox="0 0 90 84" width={90} role="img" aria-label="Omuz açısının şematik önizlemesi">
        <circle cx="45" cy="24" r="5" fill="currentColor" />
        <path d="M45 24 L45 69" transform={`rotate(${-motion.sign * angle} 45 24)`} stroke="currentColor" strokeWidth="5" />
      </svg>
      <p>Başlangıç {motion.start}°, bitiş {motion.end}°; seçili anda {angle.toLocaleString("tr-TR")}°.</p>
    </> : <p>Bitiş açısı mevcut duruştan farklı olmalı.</p>}
    <button className="astral-pill" type="button" disabled={!motion || busy} onClick={() => void download()}>
      {busy ? "Klip hazırlanıyor…" : "Hareketli modeli GLB olarak indir"}
    </button>
    {failed && <p role="alert">Hareketli model hazırlanamadı. Yeniden deneyebilirsin.</p>}
  </details>;
}
