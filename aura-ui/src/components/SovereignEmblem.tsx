import { useId } from "react";
import { astralSignalPaths, astralSignals, type AstralSignalMode } from "./astralSignals";
import AstralHorizonFace from "./AstralHorizonFace";
import { DEFAULT_CREST_SHAPE, horizonFacePaths, horizonSweep, type CrestShape } from "./astralCrestDesign";

const frame = "M18 72 43 26 89 12 128 25 148 58 148 105 122 138 80 151 42 139 18 109Z";
const letter = "M39 115 73 43 88 39 124 115 108 115 80 55 54 115Z";

export default function SovereignEmblem({shape=DEFAULT_CREST_SHAPE,sample}:{shape?:CrestShape;sample?:AstralSignalMode}) {
  const id = useId();
  return <svg className="sovereign-emblem" data-crest-shape={shape} data-crest-sample={sample ? astralSignals[sample].mark : undefined} aria-hidden="true" focusable="false" viewBox="0 0 160 160">
    <defs>
      <linearGradient id={id + "-rim"} x1="20%" y1="0%" x2="90%" y2="100%">
        <stop stopColor="var(--crest-rim-one,#e0fcff)"/><stop offset=".29" stopColor="var(--crest-rim-two,#395767)"/>
        <stop offset=".55" stopColor="var(--crest-rim-three,#142a37)"/><stop offset=".71" stopColor="var(--crest-rim-four,#8fa9b2)"/>
        <stop offset="1" stopColor="var(--crest-rim-five,#293842)"/>
      </linearGradient>
      <radialGradient id={id + "-well"} cx=".43" cy=".32" r=".72">
        <stop stopColor="var(--crest-well-one,#19303a)"/><stop offset=".65" stopColor="var(--crest-well-two,#08141d)"/><stop offset="1" stopColor="var(--crest-well-three,#02070c)"/>
      </radialGradient>
      <linearGradient id={id + "-metal"} x1="20%" y1="0%" x2="75%" y2="100%">
        <stop stopColor="var(--crest-metal-one,#f4ffff)"/><stop offset=".32" stopColor="var(--crest-metal-two,#c6d9db)"/>
        <stop offset=".57" stopColor="var(--crest-metal-three,#668e9b)"/><stop offset=".75" stopColor="var(--crest-metal-four,#9cc5cb)"/>
        <stop offset="1" stopColor="var(--crest-metal-five,#263c4a)"/>
      </linearGradient>
      <linearGradient id={id + "-glint"} x1="0%" y1="0%" x2="100%" y2="35%">
        <stop stopColor="#f6fbf3" stopOpacity="0" />
        <stop offset=".48" stopColor="#fff5da" stopOpacity=".78" />
        <stop offset="1" stopColor="#f6fbf3" stopOpacity="0" />
      </linearGradient>
      {shape === "armor" && <clipPath id={id + "-face-clip"}><path d={letter} /></clipPath>}
    </defs>
    <g className="crest-metallurgy">{shape === "horizon" ? <AstralHorizonFace identity={id} /> : <>
    <path d={frame} transform="translate(0 3)" fill="#02070e" opacity=".8"/>
    <path d={frame} fill={`url(#${id}-rim)`} stroke="#101c27" strokeWidth="1.5"/>
    <path d="M22 73 46 30 89 17 125 29 143 59 143 104 119 134 80 146 45 134 22 107Z" fill={`url(#${id}-well)`} stroke="#102735"/>
    <path className="crest-material-detail" d="M29 73 51 35 89 23M140 103 117 131 80 142" stroke="#7198a1" opacity=".43" fill="none"/>
    <path d="M52 30 63 26M116 135 126 123" stroke="var(--crest-fastener,#dbaf6d)" strokeWidth="2" fill="none"/>
    <path d="M22 73 46 30 89 17 76 27 48 38 29 75 29 106 23 107Z" className="crest-rim-light crest-material-detail" />
    <path d="M143 59 143 104 119 134 80 146 45 134 30 116 48 128 81 140 116 128 137 102Z" fill="#02070e" opacity=".54" />
    <path className="crest-track" pathLength="100" d={frame} fill="none"/>
    <path d={letter} transform="translate(0 4)" fill="#010810"/>
    <path d={letter} fill={`url(#${id}-metal)`} stroke="var(--crest-metal-edge,#e1fbff)" strokeOpacity=".62" strokeWidth=".75"/>
    <path d="M73 43 80 55 54 115 49 109ZM88 39 124 115 116 110 83 48Z" fill="var(--crest-crease,#192d3a)" opacity=".8"/>
    <g clipPath={"url(#" + id + "-face-clip)"}>
      <path className="crest-material-detail" d="M9 96 138 43M14 101 144 47M10 108 148 53M18 113 152 58" fill="none" stroke="var(--crest-texture,#e2f5ee)" opacity=".14" strokeWidth=".55" />
      <path className="crest-sheen crest-material-detail" d="M-25 127 14 29H43L4 127Z" fill={"url(#" + id + "-glint)"} />
    </g>
    <path d="M64 106 80 94 95 106 89 112H70Z" fill={`url(#${id}-metal)`} opacity=".9"/>
    <path d="m75 77 5-7 6 7-6 10Z" fill="#02090e" stroke="#628795" strokeWidth=".8"/>
    <path className="crest-crystal" d="m76 77 4-5 5 5-5 8Z"/>
    <path className="crest-inlay-cut crest-material-detail" d="m76 77 4-5 1 5-1 8Z" />
    <path d="M71 123h18l3 5-3 8H71l-3-7Z" fill="#030b13" stroke="#456675" strokeOpacity=".64" strokeWidth=".6" />
    </>}</g>
    <g className="crest-contrast-face">
      {shape === "armor" ? <>
        <path className="crest-contrast-well" d={frame}/>
        <path className="crest-contrast-letter" d={letter}/>
        <path className="crest-contrast-letter" d="M64 106 80 94 95 106 89 112H70Z"/>
        <path className="crest-contrast-inlay" d="m76 77 4-5 5 5-5 8Z"/>
      </> : <>
        <path className="crest-contrast-horizon" d={horizonSweep}/>
        <path className="crest-contrast-letter" d={horizonFacePaths.left}/>
        <path className="crest-contrast-letter" d={horizonFacePaths.right}/>
        <path className="crest-contrast-letter" d={horizonFacePaths.bridge}/>
        <path className="crest-contrast-inlay" d={horizonFacePaths.apex}/>
      </>}
      <path className="crest-contrast-well" d="M69 129 73 123H87L91 129 87 136H73Z"/>
    </g>
    <g className="crest-seal" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {Object.entries(astralSignalPaths).map(([mark, d]) => <path key={mark} className={"crest-seal-" + mark} d={d} />)}
    </g>
  </svg>;
}
