import { useId, type PointerEvent } from "react";
import { previewStockClue, questGateDistance, QUEST_GATE_BOUNDS, type QuestGateEndpoint, type QuestStep, type QuestStory } from "../spatial/storyQuestRoute";

const GUIDE_WIDTH = QUEST_GATE_BOUNDS.width;
const TOP = QUEST_GATE_BOUNDS.maxDepth;
const BOTTOM = QUEST_GATE_BOUNDS.minDepth;
const RULER_X = [-180, -90, 0, 90, 180];
const RULER_Y = [120, 150, 180, 210];
const SCALE = 1.28;
type Pair = Pick<QuestGateEndpoint,"x_cm"|"derinlik_cm">;
const present = (point: Pair | undefined) => point
  && Number.isFinite(point.x_cm) && Number.isFinite(point.derinlik_cm);
const inRange = (point: Pair) =>
  Math.abs(point.x_cm)<=GUIDE_WIDTH && point.derinlik_cm>=BOTTOM && point.derinlik_cm<=TOP;

export default function QuestGateMap({ label, story, point, step, peer, edit }: {
  label: string; story: QuestStory; point: QuestGateEndpoint; step?: QuestStep; peer?: QuestGateEndpoint;
  edit: (chosen: Pair) => void;
}) {
  const title = useId();
  const note = useId();
  const clue = step ? previewStockClue(story,step) : null;
  const measured = present(point) && peer && present(peer) ? questGateDistance(point,peer) : null;
  const clueDistance = present(point) && clue
    ? Math.hypot(point.x_cm-clue.x_cm,point.derinlik_cm-clue.derinlik_cm) : null;
  function plot(event: PointerEvent<SVGSVGElement>) {
    if (!event.isPrimary || event.button!==0) return;
    const target = event.currentTarget;
    const coordinates = target.getScreenCTM();
    if (!coordinates) return;
    let clicked: DOMPoint;
    try {
      clicked = new DOMPoint(event.clientX,event.clientY).matrixTransform(coordinates.inverse());
    } catch { return; }
    const next = { x_cm:Math.round(clicked.x/SCALE),derinlik_cm:Math.round(TOP-clicked.y/SCALE) };
    if (inRange(next)) edit(next);
  }
  function nudge(x: number, y: number) {
    if (!present(point) || !inRange(point)) return;
    edit({x_cm:Math.max(-GUIDE_WIDTH,Math.min(GUIDE_WIDTH,point.x_cm+x)),
      derinlik_cm:Math.max(BOTTOM,Math.min(TOP,point.derinlik_cm+y))});
  }
  const pos=(entry:Pair)=>({x:entry.x_cm*SCALE,y:(TOP-entry.derinlik_cm)*SCALE});
  const focus=present(point) && inRange(point) ? pos(point) : null;
  const compare=peer&&present(peer)&&inRange(peer) ? pos(peer) : null;
  const marker=clue ? pos(clue) : null;
  return <figure className="story-quest-gate-map" aria-describedby={note}>
    <figcaption id={title}>{label} yürüyüş şeridi</figcaption>
    <svg role="img" aria-labelledby={title} aria-describedby={note} viewBox="-280 -20 560 182" onPointerDown={plot}>
      <rect x={-GUIDE_WIDTH*SCALE} y={0} width={GUIDE_WIDTH*2*SCALE} height={(TOP-BOTTOM)*SCALE} rx="5"
        className="story-quest-gate-plane" />
      {RULER_X.map(x=><g key={x}>
        <line x1={x*SCALE} x2={x*SCALE} y1={0} y2={(TOP-BOTTOM)*SCALE} className="story-quest-gate-ruler" />
        <text x={x*SCALE} y={151} textAnchor="middle">{x}</text>
      </g>)}
      {RULER_Y.map(depth=><g key={depth}>
        <line x1={-GUIDE_WIDTH*SCALE} x2={GUIDE_WIDTH*SCALE} y1={pos({x_cm:0,derinlik_cm:depth}).y}
          y2={pos({x_cm:0,derinlik_cm:depth}).y} className="story-quest-gate-ruler" />
        <text x={267} y={pos({x_cm:0,derinlik_cm:depth}).y+3} textAnchor="middle">{depth}</text>
      </g>)}
      {marker && <path transform={`translate(${marker.x} ${marker.y})`} d="M 0 -7 L 7 0 0 7 -7 0 Z"
        className="story-quest-gate-clue" />}
      {compare && <rect x={compare.x-8} y={compare.y-8} width="16" height="16" className="story-quest-gate-peer" />}
      {focus && <circle cx={focus.x} cy={focus.y} r="7" className="story-quest-gate-target" />}
    </svg>
    <p id={note}>Haritaya dokun veya sayı alanlarını kullan. Daire bu uç, kare diğer uç, baklava stok ipucu.
      Mizansen değişirse gerçek uzaklığı Blender ve Godot doğrular.</p>
    {focus && <div className="aura-stage-actions">
      {([[ -10,0,"sola"],[10,0,"sağa"],[0,10,"içeri"],[0,-10,"dışarı"]] as const).map(([x,y,name])=>
        <button key={name} type="button" className="astral-pill" aria-label={`${label} 10 cm ${name} al`}
          onClick={()=>nudge(x,y)}>10 cm {name}</button>)}
    </div>}
    {focus && <p aria-live="polite">{point.x_cm} cm yatay · {point.derinlik_cm} cm derinlik
      {measured !== null && ` · diğer uçla ${Math.round(measured)} cm`}
      {clueDistance !== null && ` · stok ipucuyla ${Math.round(clueDistance)} cm`}</p>}
    {measured !== null && measured < 85 && <p>Bu iki uç arasında en az 85 cm bırak.</p>}
    {clueDistance !== null && clueDistance < 60 && <p>Stok ipucuyla geçit arasında 60 cm bırakman gerekir. Yerel 3B üretim konumu yeniden doğrular.</p>}
  </figure>;
}
