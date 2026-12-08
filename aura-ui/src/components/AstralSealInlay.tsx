import { astralSignalPaths } from "./astralSignals";

// A precision-cut status window shared by both metal faces. The geometry is
// independent of the larger orbit; the solid center makes the tiny mark
// readable against either the beveled shell or open negative space.
const bezelOutline = "M62 128 68 120H92L98 128 92 139H68Z";
const bezelWell = "M65 128 70 122H90L95 128 90 137H70Z";

export default function AstralSealInlay() {
  return <g className="crest-inlay">
    <path d={bezelOutline} className="crest-inlay-bezel" />
    <path d={bezelWell} className="crest-inlay-well" />
    <path d="M66 128 70 123H90L94 128M70 136H90" className="crest-inlay-edge" fill="none" />
    {/* Shared shape vocabulary, magnified for the recessed emblem window.
        The adjacent Turkish text remains the accessible status. */}
    <g className="crest-seal" fill="none" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round"
      transform="translate(80 129) scale(1.82 1.58) translate(-80 -129)">
      {Object.entries(astralSignalPaths).map(([mark, d]) => <path key={mark} className={"crest-seal-" + mark} d={d} />)}
    </g>
  </g>;
}
