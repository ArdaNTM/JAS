import { useId, useState } from "react";
import type { PortraitRow } from "../spatial/storyPortraitDraft";

export const BROW_EXPRESSIONS = {
  neutral: "Nötr", furrow: "Çatma", arch: "Kavis",
} as const;
type Expression = keyof typeof BROW_EXPRESSIONS;
type Side = "left" | "right";
type BrowStyle = PortraitRow["kas"];
const BASE: Record<BrowStyle, readonly number[]> = {
  dogal: [41, 38, 37, 39, 43],
  duz: [40, 39.5, 39, 40, 41],
  kemerli: [42, 37, 34, 36, 43],
};
const EXPRESSIONS = Object.keys(BROW_EXPRESSIONS) as Expression[];

export function browSketchPath(style: BrowStyle, side: Side, expression: Expression): string {
  const sign = side === "left" ? 1 : -1;
  const start = side === "left" ? 73 : 87;
  const coordinates = BASE[style].map((height, index) => {
    const t = index / 4;
    const inner = (1-t) ** 1.85;
    const arch = Math.sin(Math.PI * t);
    const shift = expression === "furrow" ? 2.8 * inner : expression === "arch" ? -.6 * arch : 0;
    const rise = expression === "furrow" ? -6.4 * inner + .95 * arch
      : expression === "arch" ? 1.1 + 6.6 * arch ** 1.25 : 0;
    return [start - sign * (index * 8 - shift), height - rise] as const;
  });
  const point = ([x,y]:readonly [number,number]) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  // Quadratics through midpoints avoid clipped peaks in three distinct contours.
  const path = [`M${point(coordinates[0])}`];
  for (let index = 1; index < coordinates.length - 1; index++) {
    const a=coordinates[index], b=coordinates[index+1];
    path.push(`Q${point(a)} ${point([(a[0]+b[0])/2,(a[1]+b[1])/2])}`);
  }
  path.push(`L${point(coordinates.at(-1)!)}`);
  return path.join(" ");
}

export function PortraitBrowSketch({ style, hair, iris }:{
  style:BrowStyle; hair:string; iris:string;
}) {
  const hint = useId();
  const [pose,setPose] = useState<Record<Side,Expression>>({left:"neutral",right:"neutral"});
  return <section className="aura-brow-sketch" aria-label="Kaş mimiği önizlemesi" aria-describedby={hint}>
    <h6>Kaş mimiği önizlemesi</h6>
    <p id={hint}>İki kaşı ayrı ayrı karşılaştır. Bu bir çizimdir; seçtiğin ifade 3B dosyaya başlangıç pozu olarak yazılmaz.</p>
    <svg viewBox="0 0 160 102" role="img"
      aria-label={`Kaş çizimi: ekranda sol ${BROW_EXPRESSIONS[pose.left].toLocaleLowerCase("tr")}, sağ ${BROW_EXPRESSIONS[pose.right].toLocaleLowerCase("tr")}`}>
      <path d="M22 30 Q80 8 138 30 V70 Q132 91 80 96 Q28 91 22 70Z" fill="#c59d84"/>
      <path d="M37 59 Q53 46 69 59 Q53 70 37 59 M91 59 Q107 46 123 59 Q107 70 91 59"
        fill="#f3ece0" stroke="#674a3f" strokeWidth="1.25"/>
      <path d="M78 59 L75 72 Q79 77 84 73 M68 84 Q80 88 92 84" fill="none" stroke="#7d584b" strokeWidth="1.5" strokeLinecap="round"/>
      <circle cx="53" cy="59" r="5" fill={iris} stroke="#343235"/>
      <circle cx="107" cy="59" r="5" fill={iris} stroke="#343235"/>
      <circle cx="53" cy="59" r="2" fill="#161922"/><circle cx="107" cy="59" r="2" fill="#161922"/>
      {(["left","right"] as const).map(side=><path key={side} data-brow-side={side}
        d={browSketchPath(style,side,pose[side])} fill="none" stroke={hair} strokeWidth="3.5" strokeLinecap="round"/>)}
    </svg>
    <div className="aura-brow-sketch-controls">
      {(["left","right"] as const).map(side=><fieldset key={side}>
        <legend>{side==="left"?"Ekranda sol kaş":"Ekranda sağ kaş"}</legend>
        {EXPRESSIONS.map(expression=><button type="button" key={expression} className="astral-pill"
          aria-pressed={expression===pose[side]} onClick={()=>setPose({...pose,[side]:expression})}>
          {BROW_EXPRESSIONS[expression]}
        </button>)}
      </fieldset>)}
    </div>
    <button type="button" className="astral-pill" disabled={pose.left==="neutral"&&pose.right==="neutral"}
      onClick={()=>setPose({left:"neutral",right:"neutral"})}>İki kaşı nötr göster</button>
  </section>;
}
