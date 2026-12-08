import { useId } from "react";

export default function SovereignEmblem() {
  const metal = useId();
  return <svg className="sovereign-emblem" aria-hidden="true" focusable="false" viewBox="0 0 160 160">
    <defs>
      <linearGradient id={metal} x1="20%" y1="0%" x2="75%" y2="100%">
        <stop stopColor="#f4ffff"/><stop offset=".27" stopColor="#8badb5"/>
        <stop offset=".5" stopColor="#e2ffff"/><stop offset=".62" stopColor="#527885"/>
        <stop offset="1" stopColor="#20313c"/>
      </linearGradient>
    </defs>
    <path d="M17 81 48 22 107 13 145 48 145 108 112 146 55 146 17 111Z" fill="#04141d" stroke="#71939e" />
    <path d="M22 80 51 27 105 18 140 51 140 106 110 141 57 141 22 109Z" fill="none" stroke="#2d5864"/>
    <path className="crest-track" pathLength="100" d="M17 81 48 22 107 13 145 48 145 108 112 146 55 146 17 111Z" fill="none" />
    <path d="M36 116 72 43 90 40 127 119 105 119 80 61 55 116 36 122Z" fill={`url(#${metal})`} stroke="#bce3e9" strokeWidth=".8" />
    <path d="M72 43 80 61 55 116 46 109Z M90 40 127 119 116 112 84 54Z" fill="#132a36" opacity=".8" />
    <path d="M66 103 80 90 94 103 89 112 71 112Z" fill={`url(#${metal})`}/>
    <path className="crest-crystal" d="M80 71 87 81 80 89 73 81Z"/>
    <path d="m51 27 13-2m56 108 9-11" fill="none" stroke="#ebbf7f" strokeWidth="2"/>
  </svg>;
}
