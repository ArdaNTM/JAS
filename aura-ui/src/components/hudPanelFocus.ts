/** Targets are resolved against the currently visible, interactive HUD only. */
export function focusVisibleHudPanel(
  panels: readonly { id: string }[], selected: string,
  currentNode: (id: string) => Pick<HTMLElement, "focus" | "isConnected"> | undefined,
): boolean {
  if (!selected || !panels.some(panel => panel.id === selected)) return false;
  const node = currentNode(selected);
  if (!node?.isConnected) return false;
  node.focus({ preventScroll: true });
  return true;
}

export type HudDismissal = Readonly<{
  panelId: string; displayId: number; phase: "pending" | "confirmed" | "failed"; recoverFocus: boolean;
}>;
type FocusTarget = Pick<HTMLElement, "focus" | "isConnected">;

/** Wait for both the existing dismissal acknowledgement and the same-display scene change. */
export function settleHudDismissal(
  attempt: HudDismissal,
  scene: { interactive: boolean; displayId: number; panels: readonly { id: string }[] } | null,
  focus: { stillInWindow: boolean; viewportHasFocus: boolean; navigator: FocusTarget | null; empty: FocusTarget | null },
): "waiting" | "finished" {
  if (!scene?.interactive || scene.displayId !== attempt.displayId || attempt.phase === "failed") return "finished";
  if (attempt.phase === "pending" || scene.panels.some(panel => panel.id === attempt.panelId)) return "waiting";
  // Never steal focus if the user moved it while the IPC request was running.
  if (attempt.recoverFocus && focus.stillInWindow && focus.viewportHasFocus) {
    const target = scene.panels.length ? focus.navigator : focus.empty;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }
  return "finished";
}
