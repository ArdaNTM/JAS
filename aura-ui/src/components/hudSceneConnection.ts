type InteractiveScene = { interactive: boolean };
type SceneDesktop<Scene extends InteractiveScene> = {
  onHudScene?: (listener: (scene: Scene) => void) => () => void;
  onHudInteractive?: (listener: (enabled: boolean) => void) => () => void;
  hudGetScene?: () => Promise<Scene | null>;
};

/** Native updates supersede bootstrap. A mode update before bootstrap is kept
 * separately until there is an actual scene to attach it to. */
export function connectHudScene<Scene extends InteractiveScene>(
  desktop: SceneDesktop<Scene> | undefined, publish: (scene: Scene | null) => void,
): () => void {
  let alive = true;
  let authoritative = false;
  let mode: boolean | undefined;
  let current: Scene | null = null;
  const replace = (scene: Scene | null) => { current = scene; publish(scene); };
  const detachScene = desktop?.onHudScene?.(scene => {
    if (!alive) return;
    authoritative = true;
    mode = undefined;
    replace(scene);
  });
  const detachMode = desktop?.onHudInteractive?.(interactive => {
    if (!alive) return;
    mode = interactive;
    if (current && current.interactive !== interactive) replace({ ...current, interactive });
  });
  void (async () => {
    try {
      const initial = await desktop?.hudGetScene?.();
      if (!alive || authoritative || !initial) return;
      replace(mode === undefined ? initial : { ...initial, interactive: mode });
    } catch { /* The native scene stream remains active if bootstrap fails. */ }
  })();
  return () => {
    alive = false;
    detachScene?.();
    detachMode?.();
  };
}
