type ViewKey = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" |
  "isComposing" | "defaultPrevented" | "preventDefault">;

export type SceneViewActions = {
  orbit: (yaw: number, pitch: number) => boolean;
  zoom: (delta: number) => boolean;
  reset: () => boolean;
};

const STEP = Math.PI / 18;

/** Consume only actions accepted by the currently focused, live canvas. */
export function handleSceneViewKey(event: ViewKey, actions: SceneViewActions) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.defaultPrevented) return false;
  if (event.shiftKey && event.key !== "+") return false;
  let handled: boolean;
  switch (event.key) {
    case "ArrowLeft": handled = actions.orbit(-STEP, 0); break;
    case "ArrowRight": handled = actions.orbit(STEP, 0); break;
    case "ArrowUp": handled = actions.orbit(0, -STEP); break;
    case "ArrowDown": handled = actions.orbit(0, STEP); break;
    case "+":
    case "=": handled = actions.zoom(-0.7); break;
    case "-": handled = actions.zoom(0.7); break;
    case "Home": handled = actions.reset(); break;
    default: return false;
  }
  if (handled) event.preventDefault();
  return handled;
}
