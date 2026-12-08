export const crestShapes=[
  {id:"armor",label:"Zırh",description:"Kapalı metal gövde ve içe işlenmiş A."},
  {id:"horizon",label:"Ufuk",description:"Açık yörünge, iki metal kanat ve aralarındaki ışık."},
] as const;
export type CrestShape=typeof crestShapes[number]["id"];
export const DEFAULT_CREST_SHAPE:CrestShape="armor";
export const crestShapeLabel=(shape:CrestShape)=>crestShapes.find(item=>item.id===shape)?.label??crestShapes[0].label;
export const horizonSweep="M142 78 A62 62 0 1 1 108 25";
const span=(start:number,end:number)=>[(start+end)/2,(end-start)/2] as const;
export const horizonDial={
  rim:[span(.13,2.4),span(2.64,Math.PI*2-1.24)],
  rail:[span(.26,2.26),span(2.82,Math.PI*2-1.39)],
  interior:[span(.49,2.66),span(2.91,4.58)],
  shoulders:[span(.16,.60),span(Math.PI-.59,Math.PI-.16)],
} as const;
