import { useId } from "react";
import QuestGateMap from "./QuestGateMap";
import {
  QUEST_GATE_BOUNDS, type QuestGateEndpoint, type QuestStory, type QuestRoute, type QuestStep,
} from "../spatial/storyQuestRoute";

type Edit = Partial<Pick<QuestGateEndpoint,"ad"|"x_cm"|"derinlik_cm">>;
const range = QUEST_GATE_BOUNDS;
const draftNumber = (value: string) => value.trim() === "" ? NaN : Number(value);

function GateEndpoint({
  label, point, roomName, patch, story, step, peer,
}: { label: string; point: QuestGateEndpoint; roomName: string; patch: (entry: Edit) => void; story: QuestStory; step?: QuestStep; peer?: QuestGateEndpoint }) {
  const note = useId();
  return <fieldset className="story-quest-end">
    <legend>{label}</legend>
    <p>{roomName}</p>
    <label className="aura-stage-field">{label} adı
      <input maxLength={range.label*2} value={point.ad} onChange={event => patch({ad:event.currentTarget.value})} />
    </label>
    <div className="story-quest-end-coordinates">
      <label className="aura-stage-field">{label} yatay konumu (cm)
        <input type="number" step={1} min={-range.width} max={range.width} aria-describedby={note}
          value={Number.isFinite(point.x_cm) ? point.x_cm : ""}
          onChange={event => patch({x_cm:draftNumber(event.currentTarget.value)})} />
      </label>
      <label className="aura-stage-field">{label} derinliği (cm)
        <input type="number" step={1} min={range.minDepth} max={range.maxDepth} aria-describedby={note}
          value={Number.isFinite(point.derinlik_cm) ? point.derinlik_cm : ""}
          onChange={event => patch({derinlik_cm:draftNumber(event.currentTarget.value)})} />
      </label>
    </div>
    <p id={note}>Açık yürüyüş şeridi: yatay −198–198 cm, derinlik 110–210 cm.</p>
    <QuestGateMap label={label} story={story} step={step} point={point} peer={peer} edit={patch} />
  </fieldset>;
}

export default function QuestGateEditor({ route, story, disabled, toggle, edit }: {
  route: QuestRoute;
  story: QuestStory;
  disabled: boolean;
  toggle: (enable: boolean) => void;
  edit: (index: number, side: "cikis" | "varis", patch: Edit) => void;
}) {
  const label = useId();
  const roomName=(id:string)=>story.rooms.find(room=>room.id===id)?.name ?? "Mekân";
  return <fieldset className="story-quest-gate-editor" disabled={disabled}>
    <legend>Yürünebilir görev geçitleri</legend>
    <label><input type="checkbox" checked={route.surum === 4} disabled={disabled || route.surum === 1}
      aria-describedby={label} onChange={event=>toggle(event.currentTarget.checked)} />
      Duraklar arasına yürünebilir geçit ekle</label>
    <p id={label}>{route.surum === 1
      ? "Geçit açmak için önce oynanabilir öykü karakterini seç."
      : "Çıkış ve varış işaretlerini sen belirle. Godot bu sıradan farklı bağlantı kurmaz."}</p>
    {route.surum === 4 && <ol className="story-quest-stops" aria-label="Onaylanacak geçitler">
      {route.gecitler.map((gate, index)=><li key={gate.kimlik} data-quest-gate={gate.kimlik}>
        <strong>{index+1}. geçit: {roomName(gate.cikis.mekan)} → {roomName(gate.varis.mekan)}</strong>
        <div className="story-quest-gate-pair">
          <GateEndpoint label={`${index+1}. geçit çıkışı`} point={gate.cikis}
            roomName={roomName(gate.cikis.mekan)} patch={next=>edit(index,"cikis",next)}
            story={story} step={route.adimlar[index]} peer={route.gecitler[index-1]?.varis} />
          <GateEndpoint label={`${index+1}. geçit varışı`} point={gate.varis}
            roomName={roomName(gate.varis.mekan)} patch={next=>edit(index,"varis",next)}
            story={story} step={route.adimlar[index+1]} peer={route.gecitler[index+1]?.cikis} />
        </div>
      </li>)}
    </ol>}
    {route.surum === 4 && <p>Godot’ta ipucundan sonra oyuncu çıkışa yürümeli. Mekân sırası değişirse etkilenen geçidi yeniden düzenle.</p>}
  </fieldset>;
}
