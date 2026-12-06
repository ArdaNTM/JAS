import { useEffect, useRef, useState } from "react";
import { planToyArmClip, previewToyArmAngle, type ToyArmChannels } from "./toyArmMotion";
import { TOY_ARM_IDS, type ToyArmId } from "./toyArmOperation";
import type { ToyRobotSceneState } from "./toyRobotDesign";

export default function ToyArmMotionPanel({ target, sceneState }: { target: string; sceneState?: ToyRobotSceneState }) {
  const [arms, setArms] = useState({
    "toy.arm.left": { enabled: false, end: 30, delay: 0 },
    "toy.arm.right": { enabled: true, end: 30, delay: 0 },
  });
  const updateArm = (id: ToyArmId, update: Partial<typeof arms[ToyArmId]>) =>
    setArms(current => ({ ...current, [id]: { ...current[id], ...update } }));
  const [seconds, setSeconds] = useState(2);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const token = useRef<object | null>(null);
  useEffect(() => () => { token.current = null; }, []);
  const channels: ToyArmChannels = Object.fromEntries(TOY_ARM_IDS.filter(id => arms[id].enabled)
    .map(id => [id, { end: arms[id].end, delay: arms[id].delay }]));
  const motions = planToyArmClip(target, sceneState, channels, seconds);
  const time = seconds * position / 100;
  async function download() {
    if (!motions || token.current) return;
    const pending = {};
    token.current = pending;
    setBusy(true); setFailed(false);
    try {
      const { exportToyArmClip } = await import("./toyArmAnimation");
      if (token.current !== pending) return;
      const bytes = await exportToyArmClip(target, sceneState, channels, seconds);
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
    <p>Bir veya iki omuz aynı klipte ayrı zamanlarda hareket edebilir. Modelin duruşu değişmez. Fizik veya motor benzetimi değildir.</p>
    <fieldset disabled={busy}>
      <legend>Hareketi ayarla</legend>
      <label>Klip süresi: {seconds} sn <input type="range" min={1} max={5} value={seconds} onChange={event => {
        const duration = event.currentTarget.valueAsNumber;
        setSeconds(duration);
        setArms(current => ({
          "toy.arm.left": { ...current["toy.arm.left"], delay: Math.min(duration - 1, current["toy.arm.left"].delay) },
          "toy.arm.right": { ...current["toy.arm.right"], delay: Math.min(duration - 1, current["toy.arm.right"].delay) },
        }));
      }} /></label>
      {TOY_ARM_IDS.map((id, index) => {
        const label = index === 0 ? "Sol kol" : "Sağ kol";
        const arm = arms[id];
        return <div key={id}>
          <label><input type="checkbox" checked={arm.enabled} onChange={event => updateArm(id, { enabled: event.currentTarget.checked })} /> {label} hareketi</label>
          {arm.enabled && <>
            <label>{label} bitiş açısı: {arm.end}° <input type="range" min={0} max={60} value={arm.end} onChange={event => updateArm(id, { end: event.currentTarget.valueAsNumber })} /></label>
            <label>{label} başlangıç beklemesi: {arm.delay} sn <input type="range" min={0} max={seconds - 1}
              disabled={seconds === 1} value={arm.delay} onChange={event => updateArm(id, { delay: event.currentTarget.valueAsNumber })} /></label>
          </>}
        </div>;
      })}
      <label>Zaman çizgisi: {time.toLocaleString("tr-TR")} sn <input type="range" min={0} max={100} value={position} disabled={!motions} onChange={event => setPosition(event.currentTarget.valueAsNumber)} /></label>
    </fieldset>
    {motions ? <div className="flex flex-wrap gap-3">{motions.map(motion => {
      const angle = previewToyArmAngle(motion, time);
      return <div key={motion.id}>
        <svg viewBox="0 0 90 84" width={90} role="img" aria-label={motion.label + " omuz açısının şematik önizlemesi"}>
          <circle cx="45" cy="24" r="5" fill="currentColor" />
          <path d="M45 24 L45 69" transform={`rotate(${-motion.sign * angle} 45 24)`} stroke="currentColor" strokeWidth="5" />
        </svg>
        <p>{motion.label}: {motion.start}° → {motion.end}°; seçili anda {angle.toLocaleString("tr-TR")}°.</p>
      </div>;
    })}</div> : <p>En az bir kol seç. Seçilen her kolun bitiş açısı mevcut duruştan farklı olmalı.</p>}
    <button className="astral-pill" type="button" disabled={!motions || busy} onClick={() => void download()}>
      {busy ? "Klip hazırlanıyor…" : "Hareketli modeli GLB olarak indir"}
    </button>
    {failed && <p role="alert">Hareketli model hazırlanamadı. Yeniden deneyebilirsin.</p>}
  </details>;
}
