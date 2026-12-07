import { useLayoutEffect, useRef, useState } from "react";
import { planToyArmClip, previewToyArmAngle, type ToyArmChannels } from "./toyArmMotion";
import { TOY_ARM_IDS, type ToyArmId } from "./toyArmOperation";
import type { ToyRobotSceneState } from "./toyRobotDesign";

export default function ToyArmMotionPanel({ target, sceneState }: { target: string; sceneState?: ToyRobotSceneState }) {
  const [arms, setArms] = useState({
    "toy.arm.left": { enabled: false, end: 30, delay: 0, interior: false, interiorTime: .5, interiorAngle: 45 },
    "toy.arm.right": { enabled: true, end: 30, delay: 0, interior: false, interiorTime: .5, interiorAngle: 45 },
  });
  const updateArm = (id: ToyArmId, update: Partial<typeof arms[ToyArmId]>) =>
    setArms(current => ({ ...current, [id]: { ...current[id], ...update } }));
  const [seconds, setSeconds] = useState(2);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const token = useRef<object | null>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  const liveScope = useRef<object | null>(null);
  const [approved, setApproved] = useState<object | null>(null);
  const channels: ToyArmChannels = Object.fromEntries(TOY_ARM_IDS.filter(id => arms[id].enabled)
    .map(id => {
      const arm = arms[id];
      return [id, { end: arm.end, delay: arm.delay,
        ...(arm.interior ? { interior: { at: arm.interiorTime, angle: arm.interiorAngle } } : {}) }];
    }));
  const hasInterior = Object.values(channels).some(channel => !!channel?.interior);
  const config = JSON.stringify([target, seconds, channels]);
  const [renderScope, setRenderScope] = useState(() => ({ config, sceneState }));
  // Reset review even if controls later return to identical values.
  if (renderScope.config !== config || renderScope.sceneState !== sceneState) {
    setRenderScope({ config, sceneState });
    setApproved(null);
  }
  useLayoutEffect(() => {
    liveScope.current = renderScope;
    setBusy(false);
    setFailed(false);
    return () => { liveScope.current = null; token.current = null; };
  }, [renderScope]);
  const motions = planToyArmClip(target, sceneState, channels, seconds);
  const time = seconds * position / 100;
  async function download() {
    if (!panel.current?.open || liveScope.current !== renderScope || !motions || token.current ||
      (hasInterior && approved !== renderScope)) return;
    const pending = {};
    const owns = () => token.current === pending && panel.current?.open === true && liveScope.current === renderScope;
    token.current = pending;
    setBusy(true); setFailed(false);
    try {
      const { exportToyArmClip } = await import("./toyArmAnimation");
      if (!owns()) return;
      const bytes = await exportToyArmClip(target, sceneState, channels, seconds);
      if (!owns()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "aura-temsili-robot-kol-hareketi.glb";
      try { document.body.append(anchor); anchor.click(); }
      finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    } catch { if (owns()) setFailed(true); }
    finally { if (token.current === pending) { token.current = null; setBusy(false); } }
  }
  function retime(arm: typeof arms[ToyArmId], duration: number) {
    const delay = Math.min(duration - 1, arm.delay);
    return { ...arm, delay, interiorTime: Math.max(delay + .1, Math.min(arm.interiorTime, duration - .1)) };
  }
  const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
  return <details ref={panel} onToggle={event => {
    if (!event.currentTarget.open) {
      token.current = null; setBusy(false); setFailed(false); setApproved(null);
      setRenderScope({ config, sceneState });
    }
  }}>
    <summary>Oyuncak kolu için hareket klibi</summary>
    <p>Bir veya iki omuz aynı klipte ayrı zamanlarda hareket edebilir. Modelin duruşu değişmez. Fizik veya motor benzetimi değildir.</p>
    <fieldset disabled={busy}>
      <legend>Hareketi ayarla</legend>
      <label>Klip süresi: {seconds} sn <input type="range" min={1} max={5} value={seconds} onChange={event => {
        const duration = event.currentTarget.valueAsNumber;
        setSeconds(duration);
        setArms(current => ({
          "toy.arm.left": retime(current["toy.arm.left"], duration),
          "toy.arm.right": retime(current["toy.arm.right"], duration),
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
              disabled={seconds === 1} value={arm.delay} onChange={event => {
              const delay = event.currentTarget.valueAsNumber;
              updateArm(id, { delay, interiorTime: Math.max(arm.interiorTime, delay + .1) });
            }} /></label>
          <label><input type="checkbox" checked={arm.interior}
            onChange={event => updateArm(id, { interior: event.currentTarget.checked })} /> {label} için ara anahtar kare</label>
          {arm.interior && <>
            <label>{label} ara kare zamanı: {fmt(arm.interiorTime)} sn
              <input aria-label={label + " ara kare zamanı"} type="range" min={arm.delay + .1}
                max={seconds - .1} step={.1} value={arm.interiorTime}
                onChange={event => updateArm(id, { interiorTime: event.currentTarget.valueAsNumber })} />
            </label>
            <label>{label} ara kare açısı: {arm.interiorAngle}°
              <input aria-label={label + " ara kare açısı"} type="range" min={0} max={60}
                value={arm.interiorAngle} onChange={event => updateArm(id, { interiorAngle: event.currentTarget.valueAsNumber })} />
            </label>
          </>}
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
        <p>{motion.label}: {motion.keyframes.map(frame => fmt(frame.at) + " sn: " + frame.angle + "°").join(" → ")}.
          Seçili anda {fmt(angle)}°.</p>
      </div>;
    })}</div> : <p>En az bir kol seç. Açıları ve ara karenin bekleme ile bitiş arasında olduğunu kontrol et; klipte en az bir açı değişmeli.</p>}
    {hasInterior && <div>
      <button className="astral-pill" type="button" disabled={!motions || busy} onClick={() => {
        if (panel.current?.open && liveScope.current === renderScope && motions && !token.current) setApproved(renderScope);
      }}>Anahtar kareleri onayla</button>
      <p role="status">{approved === renderScope
        ? "Gösterilen anahtar kareler dışa aktarmaya hazır."
        : "Gösterilen zaman ve açıları inceleyip anahtar kareleri onayla."}</p>
    </div>}
    <button className="astral-pill" type="button" disabled={!motions || busy || (hasInterior && approved !== renderScope)} onClick={() => void download()}>
      {busy ? "Klip hazırlanıyor…" : "Hareketli modeli GLB olarak indir"}
    </button>
    {failed && <p role="alert">Hareketli model hazırlanamadı. Yeniden deneyebilirsin.</p>}
  </details>;
}
