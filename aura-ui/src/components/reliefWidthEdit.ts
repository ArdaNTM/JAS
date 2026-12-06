export type ReliefWidthHistory = Readonly<{ current: number; previous: readonly number[] }>;
export type ReliefWidthProposal = Readonly<{ base: ReliefWidthHistory; width: number }>;

export const validReliefWidth = (width: number) => Number.isFinite(width) && width >= 0.8 && width <= 3.2;
export const startReliefWidth = (width: number): ReliefWidthHistory => ({ current: width, previous: [] });

export function previewReliefWidth(base: ReliefWidthHistory, raw: string): ReliefWidthProposal | null {
  if (raw.length > 100 || /[\r\n]/.test(raw)) return null;
  const text = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/[.!?]$/, "");
  const match = /^rölyef(?:in)? genişliğini ([0-9](?:[,.][0-9]{1,3})?) model birimi yap$/.exec(text);
  if (!match) return null;
  const width = Number(match[1].replace(",", "."));
  return validReliefWidth(width) && Math.abs(width - base.current) > 0.000001 ? { base, width } : null;
}

export function confirmReliefWidth(current: ReliefWidthHistory, proposal: ReliefWidthProposal): ReliefWidthHistory {
  if (proposal.base !== current || !validReliefWidth(proposal.width)) return current;
  return { current: proposal.width, previous: [...current.previous, current.current].slice(-12) };
}

export function undoReliefWidth(current: ReliefWidthHistory): ReliefWidthHistory {
  const prior = current.previous.at(-1);
  return prior === undefined ? current : { current: prior, previous: current.previous.slice(0, -1) };
}
