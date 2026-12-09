import { restoreAstralDisclosureFocus } from "./astralDisclosureFocus.ts";

type CutActivation = Readonly<{
  source: HTMLButtonElement;
  trusted: boolean;
}>;

/**
 * Cover the focus hole left by a deliberate interruption, not natural
 * playback completion. One frame allows the synchronous reply retirement
 * to commit; the request never follows a later reply's unrelated state.
 */
export function cutWithAstralFocus({ source, trusted }: CutActivation, cut: () => void) {
  const page = source.ownerDocument;
  const actions = source.parentElement;
  const follow = trusted && page.activeElement === source && actions !== null;
  cut();
  if (!follow) return;
  page.defaultView?.requestAnimationFrame(() => {
    if (source.isConnected || !actions.isConnected || page.activeElement !== page.body
      || page.querySelector("dialog[open]") || actions.querySelector("[data-astral-voice-cut]")) return;
    // Focus is not activation: “Kes ve dinle” leaves the microphone alive.
    // The persistent stop remains the next explicit, available choice.
    const microphone = actions.querySelector<HTMLButtonElement>(".astral-capture-anchor[data-capture-active=true] > button.astral-capture-stop");
    restoreAstralDisclosureFocus(microphone, "center-clipped");
    if (page.activeElement === page.body) {
      restoreAstralDisclosureFocus(actions.querySelector<HTMLButtonElement>(".astral-home-utility-toggle"), "center-clipped");
    }
  });
}
