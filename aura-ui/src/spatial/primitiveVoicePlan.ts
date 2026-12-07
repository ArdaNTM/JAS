import { parseTurkishMeasure } from "./turkishMeasure.ts";
import { emptyPlanHistory, primitivePartId, reviewPrimitivePart, reviewPrimitivePlan, type PlanHistory, type PlanReview } from "./localPrimitivePlan.ts";

const splitMeasures = (value: string) => value.split(/\s*[x×]\s*| çarpı /u).map(parseTurkishMeasure);

const part = /^(mavi|sarı|yeşil|kırmızı) (kutu|silindir) (.+?) (?:mm|milimetre)[ ,;:.]+merkez (.+?) (?:mm|milimetre)$/u;

// Labels survive speech-to-text better than a long sequence of "çarpı" values.
const spokenBox = /^(mavi|sarı|yeşil|kırmızı) kutunun genişliği (.+?)[ ,]+yüksekliği (.+?)[ ,]+derinliği (.+?) (?:mm|milimetre)[ ,;:.]+merkezi x (.+?)[ ,]+y (.+?)[ ,]+z (.+?) (?:mm|milimetre)$/u;
const spokenCylinder = /^(mavi|sarı|yeşil|kırmızı) silindirin çapı (.+?)[ ,]+yüksekliği (.+?) (?:mm|milimetre)[ ,;:.]+merkezi x (.+?)[ ,]+y (.+?)[ ,]+z (.+?) (?:mm|milimetre)$/u;

function parsePrimitiveVoiceRow(row: string): string | null {
  const box = spokenBox.exec(row);
  const cylinder = box ? null : spokenCylinder.exec(row);
  const named = box ?? cylinder;
  const match = named ?? part.exec(row);
  if (!match) return null;
  const color = match[1];
  const kind = named ? (box ? "kutu" : "silindir") : match[2];
  const count = kind === "kutu" ? 3 : 2;
  const dimensions = named ? match.slice(2, 2 + count).map(parseTurkishMeasure) : splitMeasures(match[3]);
  const coordinates = named ? match.slice(2 + count).map(parseTurkishMeasure) : splitMeasures(match[4]);
  if (dimensions.length !== count || coordinates.length !== 3 || dimensions.includes(null) || coordinates.includes(null)) return null;
  return `${color} ${kind} ${dimensions.join(" × ")} mm; merkez ${coordinates.join(" × ")} mm`;
}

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
  const normalized = rows.map(parsePrimitiveVoiceRow);
  return normalized.includes(null) ? null : checked(normalized.join("\n"));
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
  const value = values ? (values.length === 3 && !values.includes(null) ? values.join(" × ") : null) : parseTurkishMeasure(quantity);
  if (value === null) return null;
  const draft = { base, partId: primitivePartId(slot), command: `${field} ${value} mm` };
  return previewScopedPrimitiveVoicePart(base, draft) ? draft : null;
}

export function previewScopedPrimitiveVoicePart(current: PlanHistory, draft: ScopedPrimitiveVoicePart): PlanReview | null {
  return draft.base === current ? reviewPrimitivePart(current, draft.partId, draft.command) : null;
}

export type ScopedFaceGapText = Readonly<{ base: PlanHistory; text: string }>;

/** The utterance provides a distance only. The local editor must supply both parts, axis and direction. */
export function parsePrimitiveFaceGapText(raw: string): string | null {
  if (!raw || raw.length > 120 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
  const clean = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/ +/gu, " ")
    .replace(/^(?:hey )?aura(?: *[,.:] *| +)/u, "").replace(/^lütfen /u, "").replace(/[.!?]$/u, "");
  const found = /^seçili kutunun (?:yüzey )?(?:aralığını|boşluğunu) (.+?) (?:mm|milimetre) (?:yap|ayarla)$/u.exec(clean);
  if (!found) return null;
  const half = /^(.+) buçuk$/u.exec(found[1]);
  const whole = half ? parseTurkishMeasure(half[1]) : null;
  const value = half ? (whole !== null && /^\d{1,2}$/u.test(whole) ? whole + ",5" : null)
    : parseTurkishMeasure(found[1]);
  return value !== null && !value.startsWith("-") && Number(value.replace(",", ".")) <= 50 ? value : null;
}

export type ScopedAxisOffsetText = Readonly<{ base: PlanHistory; text: string }>;

/** The local editor supplies the selected part. The utterance never chooses a target by inference. */
export function parsePrimitiveAxisOffsetText(raw: string): { axis: "X" | "Y" | "Z"; distance: string } | null {
  if (!raw || raw.length > 120 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
  const clean = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/ +/gu, " ")
    .replace(/^(?:hey )?aura(?: *[,.:] *| +)/u, "").replace(/^lütfen /u, "").replace(/[.!?]$/u, "");
  const found = /^seçili parçayı ([xyz]) ekseninde (.+?) (?:mm|milimetre) (?:kaydır|taşı)$/u.exec(clean);
  if (!found) return null;
  const quantity = found[2].replace(/^(?:artı |\+(?=[0-9]))/u, "");
  const distance = parseTurkishMeasure(quantity);
  if (distance === null || (quantity !== found[2] && distance.startsWith("-")) || Number(distance.replace(",", ".")) === 0) return null;
  const axis = found[1] === "x" ? "X" : found[1] === "y" ? "Y" : "Z";
  return { axis, distance };
}

export type ScopedQuarterTurnText = Readonly<{ base: PlanHistory; text: string }>;

/** The user supplies an exact quarter-turn and axis; the editor supplies a selected box. */
export function parsePrimitiveQuarterTurnText(raw: string): "X" | "Y" | "Z" | null {
  if (!raw || raw.length > 120 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
  const clean = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/ +/gu, " ")
    .replace(/^(?:hey )?aura(?: *[,.:] *| +)/u, "").replace(/^lütfen /u, "").replace(/[.!?]$/u, "");
  const found = /^seçili kutuyu ([xyz]) ekseninde (?:90 ?°|90 derece|doksan derece|çeyrek tur) döndür$/u.exec(clean);
  return found?.[1] === "x" ? "X" : found?.[1] === "y" ? "Y" : found?.[1] === "z" ? "Z" : null;
}
