import type { CrestShape } from "./astralCrestDesign";

/**
 * Three original, machined cutouts around the crystal. The marks represent
 * actual wake/capture/playback states, not level meters. No level is implied
 * unless the separate orbit has genuine spectrum data from the active source.
 */
const slots = {
  wake: "M68 73h4m-4 7h4m16-7h4m-4 7h4",
  listening: "M70 69c-4 2-6 5-6 8s2 6 6 8m20-16c4 2 6 5 6 8s-2 6-6 8",
  speaking: "M72 69l3-3h10l3 3m-16 17 3 3h10l3-3",
} as const;

export default function AstralVoiceAperture({ shape }: { shape:CrestShape }) {
  // Ufuk carries its original crystal at the outer apex.
  const transform = shape === "horizon" ? "translate(0 -35)" : undefined;
  return <g className="crest-voice-aperture" transform={transform} fill="none" strokeLinecap="round" strokeLinejoin="round">
    {Object.entries(slots).map(([state,d])=>(
      <g key={state} className="crest-aperture-stage" data-aperture={state}>
        <path className="crest-aperture-seat" d={d} />
        <path className="crest-aperture-line" d={d} pathLength="100" />
      </g>
    ))}
  </g>;
}
