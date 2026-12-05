export const COLOR_CONTRAST_SOURCE = "https://www.w3.org/TR/2023/REC-WCAG22-20231005/#dfn-contrast-ratio";
export const NORMAL_TEXT_TARGET = 4.5;
type OpaqueHex = `#${string}`;

function luminance(color: string) {
  if (!/^#[a-f0-9]{6}$/i.test(color)) return null;
  const linear = [1, 3, 5].map(i => {
    const channel = parseInt(color.slice(i, i + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}

export function inspectColorContrast(foreground: string, background: string) {
  const text = luminance(foreground), surface = luminance(background);
  if (text === null || surface === null) return null;
  const contrast = (a: number, b: number) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  const ratio = contrast(text, surface);
  const blackRatio = contrast(0, surface), whiteRatio = contrast(1, surface);
  const suggestion = ratio >= NORMAL_TEXT_TARGET ? null : blackRatio >= whiteRatio
    ? { color: "#000000" as OpaqueHex, ratio: blackRatio }
    : { color: "#ffffff" as OpaqueHex, ratio: whiteRatio };
  return { ratio, passes: ratio >= NORMAL_TEXT_TARGET, suggestion };
}
