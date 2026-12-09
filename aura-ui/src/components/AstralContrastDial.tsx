import { useId, type CSSProperties } from "react";
import type { CrestShape } from "./astralCrestDesign";
import type { AstralSignalMode } from "./astralSignals";
import { astralDialMaterials } from "./astralDialMaterials";
import type { AstralAppearanceId } from "./astralAppearance";
import { ASTRAL_DIAL_RADIUS, ASTRAL_DIAL_SIZE, astralDialRailOrder, astralSvgCardinals, astralSvgRail } from "./astralDialGeometry";

/**
 * Fixed, geometrically distinct versions of the normal orbit signals. This
 * decorative fallback does not imply audio activity or determinate progress.
 */
export const astralContrastSignals = {
  idle: "M75 15H85M75 145H85",
  checking: "M68 19V15H74M86 15H92V19M68 141V145H74M86 145H92V141",
  arming: "M76 17H84L80 22 76 17M76 143H84L80 138 76 143",
  wake: "M12 75L17 80 12 85M148 75L143 80 148 85",
  listening: "M12 76V84M17 72V88M22 68V92M148 76V84M143 72V88M138 68V92",
  processing: "M59 19A65 65 0 0 1 101 19M96 13L103 20 94 23M101 141A65 65 0 0 1 59 141M64 147L57 140 66 137",
  responding: "M55 20A65 65 0 0 1 105 20M113 28Q119 31 123 37M105 140A65 65 0 0 1 55 140M47 132Q41 129 37 123",
  speaking: "M72 22V15M80 22V11M88 22V15M72 138V145M80 138V149M88 138V145",
  awaiting_approval: "M36 31L40 26 45 24M124 31L120 26 115 24M36 129L40 134 45 136M124 129L120 134 115 136",
  acoustic_stopped: "M72 12H88V18H72ZM69 12V18M91 12V18M72 142H88V148H72ZM69 142V148M91 142V148",
  recognizing: "M12 75H22M12 80H24M12 85H22M26 73V87M138 73V87M142 75H148M140 80H148M142 85H148",
  limited: "M71 15H77M82 12H88M82 18H88M71 145H77M82 142H88M82 148H88",
  offline: "M74 14H78M82 14H86M74 146H78M82 146H86",
  error: "M76 11L84 19M84 11L76 19M76 141L84 149M84 141L76 149",
} satisfies Record<AstralSignalMode, string>;

export default function AstralContrastDial({ shape, mode, study }: {
  shape: CrestShape; mode: AstralSignalMode; study?: AstralAppearanceId;
}) {
  const gradient = useId();
  const material = study === undefined ? undefined : astralDialMaterials[study];
  const center=ASTRAL_DIAL_SIZE/2;
  return <svg className="astral-contrast-dial" data-dial-study={study} viewBox={`0 0 ${ASTRAL_DIAL_SIZE} ${ASTRAL_DIAL_SIZE}`} aria-hidden="true" focusable="false">
    {material && <>
      <defs><radialGradient id={gradient} gradientUnits="userSpaceOnUse" cx={center} cy={center}
        r={ASTRAL_DIAL_SIZE * ASTRAL_DIAL_RADIUS * 1.16}>
        {material.glow.map((color, index)=><stop key={index} offset={[0,.55,1][index]} stopColor={color} />)}
      </radialGradient></defs>
      <rect className="crest-study-glow" width={ASTRAL_DIAL_SIZE} height={ASTRAL_DIAL_SIZE} fill={`url(#${gradient})`} />
    </>}
    <g className="astral-contrast-rail">
      {astralDialRailOrder.map((rail,index)=>{
        const outline=astralSvgRail(shape,rail);
        const ink = material ? {
          "--crest-study-ink": material.rails[index],
          "--crest-study-weight": material.weights[index],
        } as CSSProperties : undefined;
        return outline.centered
          ? <circle key={rail} data-dial-rail={rail} style={ink} cx={center} cy={center} r={outline.radius} />
          : <path key={rail} data-dial-rail={rail} style={ink} d={outline.path} />;
      })}
      <path className="astral-contrast-cardinals" d={astralSvgCardinals()}
        style={material ? { "--crest-study-ink":material.fittings[0] } as CSSProperties : undefined} />
    </g>
    <path className="astral-contrast-signal" data-contrast-signal={mode} d={astralContrastSignals[mode]} />
  </svg>;
}
