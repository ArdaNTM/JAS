export const ENGINE_CYCLE_DEGREES = 720;
export const CRANK_RADIUS = 0.145;
export const CONNECTING_ROD_LENGTH = 0.665;
export const ENGINE_STROKES = ["Güç", "Egzoz", "Emme", "Sıkıştırma"] as const;
export type EngineStroke = typeof ENGINE_STROKES[number];

export function wrapEngineCycle(degrees: number): number {
  return ((degrees % ENGINE_CYCLE_DEGREES) + ENGINE_CYCLE_DEGREES) % ENGINE_CYCLE_DEGREES;
}

// Illustrative evenly spaced six-cylinder cycle, not an OEM firing order.
const powerOffsets = [[0, 240, 480], [360, 600, 120]] as const;
export function getCylinderPose(degrees: number, bank: 0 | 1, cylinder: 0 | 1 | 2) {
  const phase = wrapEngineCycle(degrees - powerOffsets[bank][cylinder]);
  const theta = phase * Math.PI / 180;
  const side = bank === 0 ? -1 : 1;
  const pinX = side * CRANK_RADIUS * Math.cos(theta);
  const pinY = side * CRANK_RADIUS * Math.sin(theta);
  const pistonX = pinX + side * Math.sqrt(CONNECTING_ROD_LENGTH ** 2 - pinY ** 2);
  return { phase, pinX, pinY, pistonX, stroke: ENGINE_STROKES[Math.floor(phase / 180)] };
}
