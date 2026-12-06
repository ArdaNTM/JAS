import { LAMP_PARTS, type LampArrangement } from "./lampDesign";

export default function LampArrangementControls({ arrangement, blocked, onChange }: {
  arrangement: LampArrangement; blocked: boolean; onChange: (value: LampArrangement) => void;
}) {
  const separated = arrangement === "separated";
  return <section aria-label="Masa lambası parça yerleşimi" className="astral-chips">
    <p role="status">{LAMP_PARTS.map(part => part.label).join(", ")}: {separated ? "Parçalar ayrı konumda." : "Parçalar başlangıç konumunda."}</p>
    <button className="astral-pill" type="button" disabled={blocked || separated}
      onClick={() => { if (!blocked && !separated) onChange("separated"); }}>Lambanın parçalarını ayır</button>
    <button className="astral-pill" type="button" disabled={blocked || !separated}
      onClick={() => { if (!blocked && separated) onChange("assembled"); }}>Lambanın parçalarını birleştir</button>
    <small>Yerleşim GLB’ye yansır. Bu işlem geçici inceleme görünümünden ayrıdır ve geri alınabilir.</small>
  </section>;
}
