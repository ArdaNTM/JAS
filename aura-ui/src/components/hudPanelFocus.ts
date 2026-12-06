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
