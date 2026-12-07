type InteractiveScene = { interactive: boolean };
type SceneDesktop<Scene extends InteractiveScene> = {
  onHudScene?: (listener: (scene: Scene) => void) => () => void;
  onHudInteractive?: (listener: (interactive: boolean) => void) => () => void;
  hudGetScene?: () => Promise<Scene | null>;
};

/** The bootstrap read must never overwrite a later Electron scene/interaction event. */
export function subscribeDesktopHudScene<Scene extends InteractiveScene>(
    desktop: SceneDesktop<Scene> | undefined, publish: (scene: Scene) => void) {
  let alive = true;
  let receivedScene = false;
  let current: Scene | null = null;
  let sinceAttachInteractive: boolean | undefined;
  function show(scene: Scene) {
    current = scene;
    publish(scene);
  }

  const detachScene = desktop?.onHudScene?.(scene => {
    if (!alive) return;
    receivedScene = true;
    show(scene);
  });
  const detachInteractive = desktop?.onHudInteractive?.(interactive => {
    if (!alive) return;
    sinceAttachInteractive = interactive;
    if (current && current.interactive !== interactive) show({ ...current, interactive });
  });
  void Promise.resolve().then(() => !alive || receivedScene ? null : desktop?.hudGetScene?.()).then(scene => {
    if (!alive || receivedScene || !scene) return;
    show(sinceAttachInteractive === undefined ? scene : { ...scene, interactive: sinceAttachInteractive });
  }).catch(() => {
    // Bootstrap may fail when the native window is replaced. Live events are
    // still accepted; never make controls interactive in the absence of a scene.
  });

  return () => {
    alive = false;
    current = null;
    detachScene?.();
    detachInteractive?.();
  };
}
