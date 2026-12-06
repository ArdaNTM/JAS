import type { EnvelopeMockup } from "./envelopeMockup.ts";
import { reviewPedestalPlacement, type PedestalHistory } from "./envelopePedestalHistory.ts";

type MarginCommand = Readonly<{ kind: "centered-edge-margin"; marginMm: number }>;
type MarginPreview = Readonly<{
  draft: EnvelopeMockup; base: PedestalHistory; next: PedestalHistory; command: MarginCommand;
}>;

export function parsePedestalMarginCommand(text: string): MarginCommand | null {
  if (text.length > 100 || /[\r\n]/u.test(text)) return null;
  const normalized = text.trim().normalize("NFC").toLocaleLowerCase("tr-TR").replace(/\s+/gu, " ");
  const match = /^kaidenin her kenarında (\d{1,4}(?:[.,]\d{1,3})?) (?:mm|milimetre) pay bırak[.!]?$/u.exec(normalized);
  if (!match) return null;
  const marginMm = Number(match[1].replace(",", "."));
  return marginMm >= 0 && marginMm <= 1000 ? { kind: "centered-edge-margin", marginMm } : null;
}

export function previewPedestalMargin(draft: EnvelopeMockup, base: PedestalHistory, command: MarginCommand): MarginPreview | null {
  if (!base.current || command.kind !== "centered-edge-margin" || !Number.isFinite(command.marginMm)
    || command.marginMm < 0 || command.marginMm > 1000
    || Math.round(command.marginMm * 1000) / 1000 !== command.marginMm) return null;
  const extend = (value: number) => Math.round((value + 2 * command.marginMm) * 1000) / 1000;
  const next = reviewPedestalPlacement(draft, base, {
    width: extend(draft.dimensionsMm.width), depth: extend(draft.dimensionsMm.depth), x: 0, z: 0,
    lift: base.current.placement.lift,
  });
  return next && next !== base ? { draft, base, next, command } : null;
}

export function confirmPedestalMargin(draft: EnvelopeMockup, current: PedestalHistory, proposal: MarginPreview) {
  return proposal.draft === draft && proposal.base === current ? proposal.next : null;
}
