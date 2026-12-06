import { useId, useState, type Ref } from "react";

export default function HudPanelNavigator({ panels, onJump, selectRef }: {
  panels: readonly { id: string; title: string }[];
  onJump: (id: string) => boolean;
  selectRef?: Ref<HTMLSelectElement>;
}) {
  const name = useId();
  const status = useId();
  const [picked, setPicked] = useState("");
  const [message, setMessage] = useState("");
  const selected = panels.some(panel => panel.id === picked) ? picked : "";

  return <form className="hud-panel-navigator" aria-labelledby={name} onSubmit={event => {
    event.preventDefault();
    if (selected) setMessage(onJump(selected) ? "" : "Bu panel artık açık değil.");
  }}>
    <label id={name} htmlFor={name + "-list"}>Bu ekrandaki paneller</label>
    <div>
      <select id={name + "-list"} ref={selectRef} value={selected} aria-describedby={status}
        onChange={event => { setPicked(event.currentTarget.value); setMessage(""); }}>
        <option value="">Panel seçin</option>
        {panels.map((panel, i) => <option key={panel.id} value={panel.id}>{i + 1}. {panel.title}</option>)}
      </select>
      <button type="submit" disabled={!selected}>Panele git</button>
    </div>
    <small id={status} role="status">{message}</small>
  </form>;
}
