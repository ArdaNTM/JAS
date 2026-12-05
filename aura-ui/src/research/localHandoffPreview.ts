export const HANDOFF_KINDS = { order: "Sipariş", reservation: "Rezervasyon" } as const;
export type HandoffKind = keyof typeof HANDOFF_KINDS;

export const POLICIES = {
  unknown: "Bilinmiyor",
  conditional: "Koşullu (ayrıntıları kontrol et)",
  available: "Mümkün (sağlayıcıdan doğrula)",
  unavailable: "Mümkün değil",
} as const;
export type Policy = keyof typeof POLICIES;

export type LocalCandidate = {
  name: string;
  price: string;
  fees: string;
  policy: Policy;
};

export const MAX_NAME = 64;
export const MAX_AMOUNT = 10;

// Compare integer cents so a one-cent budget difference stays exact.
export function parseEuroCents(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(/[.,]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function formatEuros(cents: number): string {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "EUR" }).format(cents / 100);
}

export function compareLocalCandidates(budget: string, candidates: readonly [LocalCandidate, LocalCandidate]) {
  const budgetCents = parseEuroCents(budget);
  if (budgetCents === null || budgetCents <= 0) return null;
  const results = candidates.map(candidate => {
    const name = candidate.name.trim();
    const price = parseEuroCents(candidate.price);
    const fees = parseEuroCents(candidate.fees);
    if (!name || name.length > MAX_NAME || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name) ||
        price === null || fees === null || !Object.hasOwn(POLICIES, candidate.policy)) return null;
    const total = price + fees;
    return { name, price, fees, total, remaining: budgetCents - total, policy: candidate.policy };
  });
  const [first, second] = results;
  if (!first || !second) return null;
  return { budgetCents, candidates: [first, second] as const };
}

export function buildHandoffPreview(
  kind: HandoffKind,
  comparison: NonNullable<ReturnType<typeof compareLocalCandidates>>,
  selected: 0 | 1,
): string {
  const candidate = comparison.candidates[selected];
  const budgetResult = candidate.remaining >= 0
    ? `Bütçe içinde (${formatEuros(candidate.remaining)} kaldı).`
    : `Bütçeyi ${formatEuros(-candidate.remaining)} aşıyor.`;
  return [
    `${HANDOFF_KINDS[kind]} inceleme taslağı · İşlem yapılmadı`,
    `Seçenek ${selected + 1}: ${candidate.name}`,
    `Girilen bedel: ${formatEuros(candidate.price)}`,
    `Girilen ek ücret: ${formatEuros(candidate.fees)}`,
    `Girilen toplam: ${formatEuros(candidate.total)} · Bütçe: ${formatEuros(comparison.budgetCents)}`,
    budgetResult,
    `Girilen iptal/iade bilgisi: ${POLICIES[candidate.policy]}.`,
    "İşlemden önce güncel toplamı, ek ücretleri ve iptal/iade şartlarını sağlayıcıdan doğrula.",
  ].join("\n");
}
