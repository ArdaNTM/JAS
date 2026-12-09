import { horizonDial, type CrestShape } from "./astralCrestDesign.ts";

export type AstralArc = readonly [center:number, extent:number];
export const ASTRAL_DIAL_SIZE = 160;
export const ASTRAL_DIAL_RADIUS = .41;
export const ASTRAL_DIAL_NORTH = -Math.PI / 2;

const circle: readonly AstralArc[] = [[0,Math.PI]];
const armorDial = {
  rim:circle,
  rail:circle,
  interior:circle,
  shoulders:[[ASTRAL_DIAL_NORTH,.47],[ASTRAL_DIAL_NORTH+Math.PI,.47]],
} as const satisfies Record<keyof typeof horizonDial, readonly AstralArc[]>;

export const astralDialRailScales = {
  rim:1, rail:.865, interior:.57, shoulders:.615,
} as const;
export type AstralDialRail = keyof typeof astralDialRailScales;
export const astralDialRailOrder = ["rim","rail","interior","shoulders"] as const satisfies readonly AstralDialRail[];

export function astralDialRails(shape: CrestShape) {
  return shape === "horizon" ? horizonDial : armorDial;
}

/** Physical marks on the frame, not activity or a progress count. */
export const astralDialCardinals = { inner:.91, outer:1.025, count:4, phase:ASTRAL_DIAL_NORTH } as const;

const center = ASTRAL_DIAL_SIZE / 2;
const coordinates = (radius:number, angle:number) =>
  [center + Math.cos(angle)*radius,center + Math.sin(angle)*radius].map(value=>value.toFixed(5)).join(" ");

/** Equivalent native SVG outline; Canvas motion/spectrum never enters it. */
export function astralSvgRail(shape:CrestShape, rail:AstralDialRail) {
  const radius = ASTRAL_DIAL_SIZE * ASTRAL_DIAL_RADIUS * astralDialRailScales[rail];
  const arcs = astralDialRails(shape)[rail];
  if (arcs.length === 1 && arcs[0][1] === Math.PI) return { radius, centered:true as const };
  const path = arcs.map(([middle,extent])=>
    `M${coordinates(radius,middle-extent)}A${radius} ${radius} 0 ${Number(extent>Math.PI/2)} 1 ${coordinates(radius,middle+extent)}`).join("");
  return { radius, centered:false as const, path };
}

export function astralSvgCardinals() {
  const { inner, outer, phase, count } = astralDialCardinals;
  const radius = ASTRAL_DIAL_SIZE * ASTRAL_DIAL_RADIUS;
  return Array.from({length:count},(_,index)=>{
    const angle = phase + 2*Math.PI*index/count;
    return `M${coordinates(radius*inner,angle)}L${coordinates(radius*outer,angle)}`;
  }).join("");
}
