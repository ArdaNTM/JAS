import { emptyPlanHistory, primitivePartId, reviewPrimitivePart, reviewPrimitivePlan, type PlanHistory, type PlanReview } from "./localPrimitivePlan.ts";

const digits = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const tens = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const integer = new RegExp(`^(?:(?:(${digits.slice(2).join("|")}) )?(yüz)(?: |$))?(?:(${tens.slice(1).join("|")})(?: |$))?(${digits.slice(1).join("|")})?$`, "u");

function unsignedWords(words: string): number | null {
  if (words === "sıfır") return 0;
  const found = integer.exec(words);
  if (!found || !found.slice(1).some(Boolean)) return null;
  const [, hundreds, hundred, ten, digit] = found;
  return (hundred ? (hundreds ? digits.indexOf(hundreds) : 1) * 100 : 0)
    + (ten ? tens.indexOf(ten) * 10 : 0) + (digit ? digits.indexOf(digit) : 0);
}

function measure(value: string): string | null {
  const clean = value.trim().replace(/^−/u, "-");
  if (/^-?(?:0|[1-9]\d{0,2})(?:[,.]\d{1,2})?$/u.test(clean)) return clean;
  const signed = clean.startsWith("eksi ");
  const [whole, fraction, ...extra] = (signed ? clean.slice(5) : clean).split(" virgül ");
  const size = /^(?:0|[1-9]\d{0,2})$/u.test(whole) ? Number(whole) : unsignedWords(whole);
  if (extra.length || size === null) return null;
  if (fraction === undefined) return (signed ? "-" : "") + size;
  const digitWords = fraction.split(" ").map(word => digits.indexOf(word));
  const tensWords = unsignedWords(fraction);
  const decimal = /^\d{1,2}$/u.test(fraction) ? fraction
    : digitWords.length <= 2 && digitWords.every(digit => digit >= 0) ? digitWords.join("")
    : tensWords !== null && tensWords >= 10 && tensWords <= 99 ? String(tensWords) : null;
  return decimal === null ? null : (signed ? "-" : "") + size + "," + decimal;
}

const splitMeasures = (value: string) => value.split(/\s*[x×]\s*| çarpı /u).map(measure);

const part = /^(mavi|sarı|yeşil|kırmızı) (kutu|silindir) (.+?) (?:mm|milimetre)[ ,;:.]+merkez (.+?) (?:mm|milimetre)$/u;

/** Recognizes only one explicit, bounded local plan; never guesses coordinates or units. */
export function canonicalReviewedPrimitivePlan(input: string): string | null {
  if (!input || input.length > 850 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input.replace(/\r?\n/gu, ""))) return null;
  const checked = (plan: string) => reviewPrimitivePlan(emptyPlanHistory(), plan) ? plan : null;
  const clean = input.normalize("NFC").toLocaleLowerCase("tr-TR").trim();
  const alreadyTyped = checked(clean);
  if (alreadyTyped) return alreadyTyped;
  const prefix = /^(?:aura(?: *[,.:] *| +))?parça planı(?: *[:,] *| +)/u;
  if (!prefix.test(clean)) return null;
  const rows = clean.replace(prefix, "").replace(/[.!?]$/u, "").replace(/(?:\r?\n| +)+/gu, " ")
    .split(/(?:[ ,;.]+)sonraki parça(?: *[:,] *| +)/u);
  if (rows.length < 2 || rows.length > 4) return null;
  const normalized: string[] = [];
  for (const row of rows) {
    const found = part.exec(row);
    if (!found) return null;
    const [, color, kind, sizes, center] = found;
    const dimensions = splitMeasures(sizes), coordinates = splitMeasures(center);
    if (dimensions.length !== (kind === "kutu" ? 3 : 2) || coordinates.length !== 3
      || dimensions.includes(null) || coordinates.includes(null)) return null;
    normalized.push(`${color} ${kind} ${dimensions.join(" × ")} mm; merkez ${coordinates.join(" × ")} mm`);
  }
  return checked(normalized.join("\n"));
}

export type ScopedPrimitiveVoicePart = Readonly<{ base: PlanHistory; partId: string; command: string }>;

const ordinals = ["birinci", "ikinci", "üçüncü", "dördüncü"] as const;
const voicePart = /^(?:(birinci|ikinci|üçüncü|dördüncü|[1-4]\.) parçanın|parça ([1-4])[:,]?) (genişlik|genişliğini|yükseklik|yüksekliğini|derinlik|derinliğini|çap|çapını|merkez(?:ini)?|[xyz] merkezi(?:ni)?) (.+?) (?:mm|milimetre) (?:yap|ayarla)$/u;

/** Only an explicit numbered part and one bounded millimetre revision. */
export function scopeReviewedPrimitiveVoicePart(base: PlanHistory, raw: string): ScopedPrimitiveVoicePart | null {
  if (!raw || raw.length > 150 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
  const cleaned = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/^aura(?: *[,.:] *| +)/u, "").replace(/[.!?]$/u, "").replace(/ +/gu, " ");
  const [, ordinal, numbered, field, quantity] = voicePart.exec(cleaned) ?? [];
  if (!field) return null;
  const slot = numbered ? Number(numbered) - 1 : ordinal.endsWith(".") ? Number(ordinal.slice(0, -1)) - 1
    : ordinals.findIndex(word => word === ordinal);
  if (slot < 0 || slot > 3) return null;
  const isPosition = field === "merkez" || field === "merkezini";
  const values = isPosition ? splitMeasures(quantity) : null;
  const value = values ? (values.length === 3 && !values.includes(null) ? values.join(" × ") : null) : measure(quantity);
  if (value === null) return null;
  const draft = { base, partId: primitivePartId(slot), command: `${field} ${value} mm` };
  return previewScopedPrimitiveVoicePart(base, draft) ? draft : null;
}

export function previewScopedPrimitiveVoicePart(current: PlanHistory, draft: ScopedPrimitiveVoicePart): PlanReview | null {
  return draft.base === current ? reviewPrimitivePart(current, draft.partId, draft.command) : null;
}
