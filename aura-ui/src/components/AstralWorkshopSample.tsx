import { astralSignals, type AstralSignalMode } from "./astralSignals";

const states = Object.entries(astralSignals) as [AstralSignalMode, (typeof astralSignals)[AstralSignalMode]][];

/** A local specimen shared across the appearance views. It cannot change the live AURA state. */
export default function AstralWorkshopSample({ value, onChange }: {
  value:AstralSignalMode;
  onChange:(value:AstralSignalMode)=>void;
}) {
  return <label className="crest-workshop-sample">Örnek durum
    <select value={value} onChange={event=>{
      const option = states.find(([mode])=>mode===event.currentTarget.value);
      if (option) onChange(option[0]);
    }}>
      {states.map(([mode,signal])=><option key={mode} value={mode}>{signal.label}</option>)}
    </select>
  </label>;
}
