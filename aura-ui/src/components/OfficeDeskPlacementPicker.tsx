import { OFFICE_DESK_PLACEMENTS, type OfficeDeskPlacement } from "./officeDeskPlacement";

export default function OfficeDeskPlacementPicker({ current, disabled, onSelect }: {
  current: OfficeDeskPlacement;
  disabled: boolean;
  onSelect: (value: OfficeDeskPlacement) => void;
}) {
  return <section aria-label="Çalışma masası yerleşimi" className="astral-chips">
    <span>Çalışma masası konumu</span>
    {OFFICE_DESK_PLACEMENTS.map(({ id, label }) => <button
      key={id} type="button" className="astral-pill" aria-pressed={id === current}
      disabled={disabled} onClick={() => onSelect(id)}>{label}</button>)}
  </section>;
}
