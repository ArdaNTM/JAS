type DragBridge = {
  hudDragStart?: (id: string, ticket: string) => Promise<boolean>;
  hudDragEnd?: (ticket: string, commit: boolean) => Promise<boolean>;
};
type DragPointer = {
  button: number; isPrimary: boolean; pointerId: number;
  currentTarget: Pick<HTMLElement, "setPointerCapture" | "hasPointerCapture" | "releasePointerCapture">;
};

/** One local pointer capture, tied to the native gesture that it started. */
export function createDesktopHudDrag(target: Pick<Window, "addEventListener" | "removeEventListener">,
  newTicket: () => string) {
  let active: { panelId: string; cancel: () => void } | null = null;
  return {
    cancel(panelId?: string): boolean {
      if (!active || (panelId !== undefined && active.panelId !== panelId)) return false;
      active.cancel();
      return true;
    },
    start(pointer: DragPointer, id: string, bridge?: DragBridge) {
      if (active || !pointer.isPrimary || pointer.button !== 0 ||
          !bridge?.hudDragStart || !bridge.hudDragEnd) return;
      const { pointerId, currentTarget } = pointer;
      const ticket = newTicket();
      try { currentTarget.setPointerCapture(pointerId); } catch { return; }
      const finish = (commit: boolean, notify = true) => {
        if (active?.cancel !== cancel) return;
        active = null;
        for (const type of pointerEvents) target.removeEventListener(type, onPointer, true);
        target.removeEventListener("blur", cancel);
        target.removeEventListener("pagehide", cancel);
        try {
          if (currentTarget.hasPointerCapture(pointerId)) currentTarget.releasePointerCapture(pointerId);
        } catch { /* The original element may have left this renderer. */ }
        if (notify) void bridge.hudDragEnd?.(ticket, commit).catch(() => {});
      };
      const cancel = () => finish(false);
      const pointerEvents = ["pointerup", "pointercancel", "lostpointercapture"] as const;
      const onPointer = (event: PointerEvent) => {
        if (event.pointerId === pointerId) finish(event.type === "pointerup");
      };
      active = { panelId: id, cancel };
      for (const type of pointerEvents) target.addEventListener(type, onPointer, true);
      target.addEventListener("blur", cancel);
      target.addEventListener("pagehide", cancel);
      void bridge.hudDragStart(id, ticket).then(accepted => {
        if (!accepted) finish(false, false);
      }).catch(cancel);
    },
  };
}
