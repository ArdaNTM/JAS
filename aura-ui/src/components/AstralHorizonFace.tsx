import { horizonSweep } from "./astralCrestDesign";

const wingLeft="M34 111 74 40 77 56 54 103 43 112Z";
const wingRight="M83 42 129 111 115 110 107 102 81 62Z";

export default function AstralHorizonFace({identity}:{identity:string}) {
  const gradient=(name:string)=>`url(#${identity}-${name})`;
  return <>
    <defs>
      <linearGradient id={identity+"-horizon-wing"} x1="20%" y1="0%" x2="75%" y2="100%">
        <stop stopColor="var(--crest-metal-one,#eff9fb)" />
        <stop offset=".34" stopColor="var(--crest-metal-two,#a9c5cc)" />
        <stop offset=".66" stopColor="var(--crest-metal-three,#517784)" />
        <stop offset="1" stopColor="var(--crest-metal-five,#233846)" />
      </linearGradient>
      <linearGradient id={identity+"-horizon-arc"} x1="5%" y1="85%" x2="77%" y2="11%">
        <stop stopColor="var(--crest-rim-five,#233846)" />
        <stop offset=".27" stopColor="var(--crest-rim-three,#284450)" />
        <stop offset=".62" stopColor="var(--crest-rim-four,#76929b)" />
        <stop offset="1" stopColor="var(--crest-rim-one,#d4eff5)" />
      </linearGradient>
      <clipPath id={identity+"-face-clip"}><path d={wingLeft}/><path d={wingRight}/></clipPath>
    </defs>
    <path d="M31 82A49 49 0 0 1 80 32H89L122 67V99L101 118H59L39 101Z" fill={gradient("well")} opacity=".76" className="crest-horizon-well" />
    <path d={horizonSweep} fill="none" stroke="#010912" strokeWidth="8" opacity=".8" />
    <path d={horizonSweep} fill="none" stroke={gradient("horizon-arc")} strokeWidth="3.3" className="crest-horizon-rim" />
    <path d="M20 85 A62 62 0 0 1 76 18 L86 19 A61 61 0 0 0 26 86Z" fill="var(--crest-rim-four,#76929b)" opacity=".55" className="crest-material-detail"/>
    <path d="M21 100 A62 62 0 0 0 77 143 L87 143 A57 57 0 0 1 27 99Z" fill="var(--crest-rim-two,#48626c)" opacity=".52" className="crest-material-detail"/>
    <path d="M122 34 A63 63 0 0 1 138 52 M141 66 L143 72" stroke="var(--crest-fastener,#d7b079)" strokeWidth="2.3" fill="none" className="crest-horizon-segment"/>
    <path d={horizonSweep} className="crest-track" fill="none" pathLength="100"/>
    <path d="M34 111 54 103 56 104 45 116 34 115Z M107 102 115 110 129 111 128 115 114 115Z" fill="var(--crest-crease,#162738)"/>
    <g className="crest-horizon-monogram" fill={gradient("horizon-wing")} stroke="var(--crest-metal-edge,#cbe5e8)" strokeOpacity=".78" strokeWidth=".9">
      <path d={wingLeft}/><path d={wingRight}/><path d="M61 94 79 82 100 94 94 97 80 90 65 97Z"/>
    </g>
    <path d="M38 107 74 44 73 58 47 108Z M85 50 124 108 116 106 86 66Z" fill="var(--crest-metal-four,#8daeb4)" opacity=".46" className="crest-material-detail"/>
    <path d="M53 93 62 76M55 94 64 77M103 89l-9-13M105 88l-9-13" stroke="var(--crest-texture,#e2f5ee)" strokeWidth=".5" opacity=".35" fill="none" className="crest-material-detail"/>
    <g clipPath={gradient("face-clip")}><path className="crest-sheen crest-material-detail" d="M-25 127 14 29H43L4 127Z" fill={gradient("glint")}/></g>
    <path d="M80 34 84 41 80 52 76 41Z" className="crest-crystal crest-horizon-apex"/>
    <path d="M67 129 72 122H88L93 129 88 136H72Z" fill="var(--crest-label-back,#030b13)" stroke="var(--crest-label-edge,#536a7b)" strokeWidth=".85"/>
  </>;
}
