export type DrawerPlacement = "left" | "right";

/** An explicit, window-only choice; native radios provide focus and arrow navigation. */
export default function DrawerPlacementControl({ placement, onChoose }: {
  placement: DrawerPlacement;
  onChoose: (placement: DrawerPlacement) => void;
}) {
  return <fieldset className="astral-drawer-placement" aria-describedby="aura-drawer-placement-help">
    <legend>Panel konumu</legend>
    <div>
      <label><input type="radio" name="aura-drawer-placement" checked={placement === "left"}
        onChange={() => onChoose("left")} /> Sol kenar</label>
      <label><input type="radio" name="aura-drawer-placement" checked={placement === "right"}
        onChange={() => onChoose("right")} /> Sağ kenar</label>
    </div>
    <small id="aura-drawer-placement-help">Dar pencerede panel tam genişlikte açılır.</small>
  </fieldset>;
}
