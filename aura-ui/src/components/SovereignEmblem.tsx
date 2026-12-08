import { useId } from "react";

const frame = "M18 72 43 26 89 12 128 25 148 58 148 105 122 138 80 151 42 139 18 109Z";
const letter = "M39 115 73 43 88 39 124 115 108 115 80 55 54 115Z";

export default function SovereignEmblem() {
  const id = useId();
  return <svg className="sovereign-emblem" aria-hidden="true" focusable="false" viewBox="0 0 160 160">
    <defs>
      <linearGradient id={id + "-rim"} x1="20%" y1="0%" x2="90%" y2="100%">
        <stop stopColor="#e0fcff"/><stop offset=".29" stopColor="#395767"/>
        <stop offset=".55" stopColor="#142a37"/><stop offset=".71" stopColor="#8fa9b2"/>
        <stop offset="1" stopColor="#293842"/>
      </linearGradient>
      <radialGradient id={id + "-well"} cx=".43" cy=".32" r=".72">
        <stop stopColor="#19303a"/><stop offset=".65" stopColor="#08141d"/><stop offset="1" stopColor="#02070c"/>
      </radialGradient>
      <linearGradient id={id + "-metal"} x1="20%" y1="0%" x2="75%" y2="100%">
        <stop stopColor="#f4ffff"/><stop offset=".32" stopColor="#c6d9db"/>
        <stop offset=".57" stopColor="#668e9b"/><stop offset=".75" stopColor="#9cc5cb"/>
        <stop offset="1" stopColor="#263c4a"/>
      </linearGradient>
    </defs>
    <path d={frame} transform="translate(0 3)" fill="#02070e" opacity=".8"/>
    <path d={frame} fill={`url(#${id}-rim)`} stroke="#101c27" strokeWidth="1.5"/>
    <path d="M22 73 46 30 89 17 125 29 143 59 143 104 119 134 80 146 45 134 22 107Z" fill={`url(#${id}-well)`} stroke="#102735"/>
    <path d="M29 73 51 35 89 23M140 103 117 131 80 142" stroke="#7198a1" opacity=".43" fill="none"/>
    <path d="M52 30 63 26M116 135 126 123" stroke="#dbaf6d" strokeWidth="2" fill="none"/>
    <path className="crest-track" pathLength="100" d={frame} fill="none"/>
    <path d={letter} transform="translate(0 4)" fill="#010810"/>
    <path d={letter} fill={`url(#${id}-metal)`} stroke="#e1fbff" strokeOpacity=".62" strokeWidth=".75"/>
    <path d="M73 43 80 55 54 115 49 109ZM88 39 124 115 116 110 83 48Z" fill="#192d3a" opacity=".8"/>
    <path d="M64 106 80 94 95 106 89 112H70Z" fill={`url(#${id}-metal)`} opacity=".9"/>
    <path d="m75 77 5-7 6 7-6 10Z" fill="#02090e" stroke="#628795" strokeWidth=".8"/>
    <path className="crest-crystal" d="m77 77 3-4 4 4-4 7Z"/>
    <g className="crest-seal" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path className="crest-seal-rest" d="M76 128h8"/>
      <path className="crest-seal-wake" d="m76 130 4-4 4 4"/>
      <path className="crest-seal-listen" d="M75 132v-3m5 3v-8m5 8v-5"/>
      <path className="crest-seal-work" d="M75 130h2m2 0h2m2 0h2"/>
      <path className="crest-seal-speak" d="M76 131v-4h2l3-3v10l-3-3Zm8-4q3 2 0 4"/>
      <path className="crest-seal-review" d="M76 129v-2a4 4 0 0 1 8 0v2m-9 0h10v5H75Z"/>
      <path className="crest-seal-offline" d="m77 126 6 6m0-6-6 6"/>
    </g>
  </svg>;
}
