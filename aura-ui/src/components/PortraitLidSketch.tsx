import { useId, useState } from "react";
import "./portraitLidSketch.css";

type Side = "left" | "right";
type EyePose = Readonly<Record<Side, number> & { blink: number }>;
const NEUTRAL: EyePose = { left: 0, right: 0, blink: 0 };
const PERCENT = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });
const EDGES = { left: 52, right: 116 } as const;

const PRESETS = [
  { label: "Hafif kuşku", pose: { left: -68, right: -15, blink: 0 } },
  { label: "Şaşkınlık", pose: { left: 85, right: 85, blink: 0 } },
  { label: "Tek taraflı ifade", pose: { left: 56, right: -54, blink: 0 } },
] as const;

function aperture(signed: number, blink: number) {
  // Upper and lower arcs approach a common closure line. Multiply the
  // signed expression by the unclosed portion, instead of widening a blink.
  const openness = 1 - blink / 100;
  const amount = signed / 100;
  return {
    upper: (14 + amount * (amount < 0 ? 8 : 5)) * openness,
    lower: (8 + amount * (amount < 0 ? 3.5 : 2.5)) * openness,
    tilt: 2 * openness,
  };
}

function eyeGeometry(x: number, signed: number, blink: number) {
  const { upper, lower, tilt } = aperture(signed, blink);
  const a = x - 24, b = x + 24;
  const bend = (orientation: number, height: number) =>
    `C${x - 13} ${(39 + orientation * height).toFixed(2)} ${x + 12} ${(38 + orientation * height).toFixed(2)} ${b} ${(40 + tilt).toFixed(2)}`;
  return {
    upper: `M${a} 41 ${bend(-1, upper)}`,
    aperture: `M${a} 41 ${bend(-1, upper)} C${x + 12} ${(40 + lower).toFixed(2)} ${x - 12} ${(41 + lower).toFixed(2)} ${a} 41 Z`,
  };
}

function describeSight(value: number) {
  if (value === 0) return "Nötr";
  return `${value < 0 ? "Kısma" : "Geniş açma"} ${PERCENT.format(Math.abs(value) / 100)}`;
}

function describeBlink(value: number) {
  return value === 0 ? "Kapama yok" : value === 100 ? "Tam kapalı" : `Kapama ${PERCENT.format(value / 100)}`;
}

function EyeSketch({ pose, tint, label }: { pose: EyePose; tint: string; label: string }) {
  const maskId = useId();
  return <svg viewBox="0 0 168 75" role="img"
    aria-label={`${label}: ekranda sol ${describeSight(pose.left)}, sağ ${describeSight(pose.right)}; ${describeBlink(pose.blink)}`}>
    <path d="M8 28Q24 10 54 11Q78 12 84 19Q90 12 114 11Q144 10 160 28V58Q145 72 115 69H53Q23 72 8 58Z"
      className="aura-lid-sketch-skin" />
    <path d="M19 29Q38 16 70 25 M99 25Q130 16 150 29 M84 31Q79 43 84 52"
      fill="none" className="aura-lid-sketch-face" strokeWidth="1.5" strokeLinecap="round" />
    {(["left", "right"] as const).map(side => {
      const x = EDGES[side];
      const id = `${maskId}-${side}`;
      const shape = eyeGeometry(x, pose[side], pose.blink);
      return <g key={side} data-lid-eye={side}>
        <defs><clipPath id={id}><path d={shape.aperture} /></clipPath></defs>
        {pose.blink < 100 && <>
          <path d={shape.aperture} className="aura-lid-sketch-sclera" data-lid-opening={side} />
          <g clipPath={`url(#${id})`}>
            <circle className="aura-lid-sketch-iris" cx={x} cy="39" r="10.5" fill={tint} />
            <circle className="aura-lid-sketch-pupil" cx={x} cy="39" r="4.25" />
            <circle className="aura-lid-sketch-reflection" cx={x-3} cy="36" r="1.4" />
          </g>
        </>}
        <path d={pose.blink === 100 ? `M${x - 24} 41Q${x} 37 ${x + 24} 41` : shape.upper}
          className="aura-lid-sketch-lash" fill="none" strokeWidth="2.25" strokeLinecap="round" />
      </g>;
    })}
  </svg>;
}

function PoseSlider({ label, value, min, renderValue, onChange }: {
  label: string; value: number; min: number; renderValue: (value: number) => string; onChange: (value: number) => void;
}) {
  const name = useId();
  return <div className="aura-lid-sketch-control">
    <label htmlFor={name}>{label}</label>
    <output aria-hidden="true" htmlFor={name}>{renderValue(value)}</output>
    <input id={name} type="range" min={min} max={100} step={1} value={value}
      aria-valuetext={renderValue(value)} onChange={event => onChange(event.target.valueAsNumber)} />
    <span aria-hidden="true">{min < 0 ? "Kıs" : "Açık"}</span>
    <span aria-hidden="true">{min < 0 ? "Geniş aç" : "Kapalı"}</span>
  </div>;
}

export function PortraitLidSketch({ iris }: { iris: string }) {
  const hint = useId();
  const [pose, setPose] = useState<EyePose>(NEUTRAL);
  const update = (axis: keyof EyePose, value: number) => setPose(old => ({ ...old, [axis]: value }));
  return <section className="aura-lid-sketch" aria-label="Göz açıklığı karşılaştırması" aria-describedby={hint}>
    <h6>Göz açıklığı karşılaştırması</h6>
    <p id={hint}>Nötr yüzle seçtiğin ifadeyi yan yana gör. Bu, 3B modelin birebir görüntüsü değil.
      Kaydırıcılar yalnız bu çizimi değiştirir. Model nötr açılır.</p>
    <div className="aura-lid-sketch-pair">
      <figure><EyeSketch pose={NEUTRAL} tint={iris} label="Nötr referans" /><figcaption>Nötr referans</figcaption></figure>
      <figure><EyeSketch pose={pose} tint={iris} label="Deneme pozu" /><figcaption>Deneme pozu</figcaption></figure>
    </div>
    <fieldset className="aura-lid-sketch-controls">
      <legend>Deneme pozu</legend>
      <PoseSlider label="Ekranda sol göz açıklığı" value={pose.left} min={-100}
        renderValue={describeSight} onChange={value => update("left", value)} />
      <PoseSlider label="Ekranda sağ göz açıklığı" value={pose.right} min={-100}
        renderValue={describeSight} onChange={value => update("right", value)} />
      <PoseSlider label="İki gözü kapama" value={pose.blink} min={0}
        renderValue={describeBlink} onChange={value => update("blink", value)} />
    </fieldset>
    <div className="aura-lid-sketch-presets" role="group" aria-label="Örnek deneme pozları">
      {PRESETS.map(({label,pose: example}) => <button key={label} type="button" className="astral-pill"
        onClick={() => setPose(example)}
        aria-pressed={pose.left === example.left && pose.right === example.right && pose.blink === example.blink}>{label}</button>)}
      <button type="button" className="astral-pill" disabled={pose.left === 0 && pose.right === 0 && pose.blink === 0}
        onClick={() => setPose(NEUTRAL)}>Göz çizimini nötrle</button>
    </div>
  </section>;
}
