const OPEN_TEXT_PANEL = new Set(["sohbeti aç", "sohbet panelini aç", "yazı panelini aç"]);

/**
 * An exact, local UI shortcut, not an instruction parser. A joined phrase
 * needs its own wake prefix. A bare phrase is allowed only after the actual
 * temporary wake window from the consented transcript-wake mode.
 */
export function voiceComposerShortcut(raw: string, activeWakeWindow: boolean): boolean {
  if (!raw || raw.length > 78 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return false;
  const normalized = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?…]+$/u, "").trim().replace(/ +/gu, " ");
  const addressed = /^hey aura(?:[ ,.:;!?—–-]+)(.+)$/u.exec(normalized);
  return OPEN_TEXT_PANEL.has(addressed?.[1] ?? (activeWakeWindow ? normalized : ""));
}
