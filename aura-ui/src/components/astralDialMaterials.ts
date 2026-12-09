import type { AstralAppearanceId } from "./astralAppearance.ts";

/** Material only: every actual status retains its own independent signal. */
type AstralDialMaterial = {
  glow: readonly [center:string, middle:string, edge:string];
  rails: readonly [outer:string, inner:string, aperture:string, shoulders:string];
  fittings: readonly [cardinal:string, minor:string];
  weights: readonly [outer:number, inner:number, aperture:number, shoulders:number];
};

export const astralDialMaterials = {
  // The original cool Astral instrument remains exactly the default.
  astral: {
    glow:["#102e40eb","#0b283c80","#06162200"],
    rails:["#54788c57","#779aa763","#74a7b151","#83aeb755"],
    fittings:["#ce9e66","#6b9ba8"],
    weights:[.65,.8,1.05,.78],
  },
  // A warm blackened inner casing and quieter, softly burnished copper.
  oled: {
    glow:["#211a13e8","#1f180f88","#130e0800"],
    rails:["#8b745a75","#aa8c678a","#a48c657a","#c19e6b69"],
    fittings:["#cba15a","#b89970"],
    weights:[.65,.8,1.05,.78],
  },
  // A precise, clear etched surround. Give the rail more weight, not more
  // movement: work/speech markers above it still own the visual emphasis.
  clear: {
    glow:["#0b202ee8","#0b1c2b85","#03132000"],
    rails:["#b5dbe481","#c4edf2a3","#b9e8ef9b","#cff5faa3"],
    fittings:["#e3eff4","#b5dfe6"],
    weights:[.85,1.15,1.2,1.04],
  },
} as const satisfies Record<AstralAppearanceId, AstralDialMaterial>;
