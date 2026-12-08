import type { CrestShape } from "./astralCrestDesign";
import type { AstralSignalMode } from "./astralSignals";

/**
 * Fixed, geometrically distinct versions of the normal orbit signals. This
 * decorative fallback does not imply audio activity or determinate progress.
 */
export const astralContrastSignals = {
  idle: "M75 15H85M75 145H85",
  wake: "M12 75L17 80 12 85M148 75L143 80 148 85",
  listening: "M12 76V84M17 72V88M22 68V92M148 76V84M143 72V88M138 68V92",
  processing: "M59 19A65 65 0 0 1 101 19M96 13L103 20 94 23M101 141A65 65 0 0 1 59 141M64 147L57 140 66 137",
  responding: "M55 20A65 65 0 0 1 105 20M113 28Q119 31 123 37M105 140A65 65 0 0 1 55 140M47 132Q41 129 37 123",
  speaking: "M72 22V15M80 22V11M88 22V15M72 138V145M80 138V149M88 138V145",
  awaiting_approval: "M36 31L40 26 45 24M124 31L120 26 115 24M36 129L40 134 45 136M124 129L120 134 115 136",
  offline: "M74 14H78M82 14H86M74 146H78M82 146H86",
  error: "M76 11L84 19M84 11L76 19M76 141L84 149M84 141L76 149",
} satisfies Record<AstralSignalMode, string>;

export default function AstralContrastDial({ shape, mode }: { shape: CrestShape; mode: AstralSignalMode }) {
  return <svg className="astral-contrast-dial" viewBox="0 0 160 160" aria-hidden="true" focusable="false">
    <g className="astral-contrast-rail">
      {shape === "armor" ? <>
        <circle cx="80" cy="80" r="52" />
        <path d="M37 33A64 64 0 0 1 58 20M102 20A64 64 0 0 1 123 33M37 127A64 64 0 0 0 58 140M102 140A64 64 0 0 0 123 127" />
      </> : <>
        <path d="M131 76A52 52 0 1 1 104 34M126 102L118 115M109 121L101 127" />
        <path d="M132 45A63 63 0 0 1 139 60M32 40A63 63 0 0 1 59 21M35 126A63 63 0 0 0 57 139" />
      </>}
    </g>
    <path className="astral-contrast-signal" data-contrast-signal={mode} d={astralContrastSignals[mode]} />
  </svg>;
}
