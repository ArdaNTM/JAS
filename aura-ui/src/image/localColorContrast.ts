export const COLOR_CONTRAST_SOURCE = "https://www.w3.org/TR/2023/REC-WCAG22-20231005/#dfn-contrast-ratio";
export const NORMAL_TEXT_TARGET = 4.5;
export const NON_TEXT_TARGET = 3;
export const NON_TEXT_SOURCE = "https://www.w3.org/TR/2023/REC-WCAG22-20231005/#non-text-contrast";
type OpaqueHex = `#${string}`;

function luminance(color: string) {
  if (!/^#[a-f0-9]{6}$/i.test(color)) return null;
  const linear = [1, 3, 5].map(i => {
    const channel = parseInt(color.slice(i, i + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}

const contrast = (a: number, b: number) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);

export function inspectColorContrast(foreground: string, background: string) {
  const text = luminance(foreground), surface = luminance(background);
  if (text === null || surface === null) return null;
  const ratio = contrast(text, surface);
  const blackRatio = contrast(0, surface), whiteRatio = contrast(1, surface);
  const suggestion = ratio >= NORMAL_TEXT_TARGET ? null : blackRatio >= whiteRatio
    ? { color: "#000000" as OpaqueHex, ratio: blackRatio }
    : { color: "#ffffff" as OpaqueHex, ratio: whiteRatio };
  return { ratio, passes: ratio >= NORMAL_TEXT_TARGET, suggestion };
}

/** One opaque indicator touching the two explicitly supplied flat surfaces. */
export function inspectBorderContrast(border: string, inside: string, outside: string) {
  const edge = luminance(border), inner = luminance(inside), outer = luminance(outside);
  if (edge === null || inner === null || outer === null) return null;
  const ratios = [contrast(edge, inner), contrast(edge, outer)] as const;
  const passes = ratios.every(ratio => ratio >= NON_TEXT_TARGET);
  let suggestion: { color: OpaqueHex; ratios: readonly [number, number]; minimum: number } | null = null;
  if (!passes) {
    for (let gray = 0; gray <= 255; gray++) {
      const component = gray.toString(16).padStart(2, "0");
      const color: OpaqueHex = `#${component.repeat(3)}`;
      const level = luminance(color)!;
      const pair = [contrast(level, inner), contrast(level, outer)] as const;
      const minimum = Math.min(...pair);
      if (minimum >= NON_TEXT_TARGET && (!suggestion || minimum > suggestion.minimum)) {
        suggestion = { color, ratios: pair, minimum };
      }
    }
  }
  return { ratios, passes, suggestion };
}
