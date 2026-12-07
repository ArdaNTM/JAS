import { parseMeasurement } from "./orthographicEnvelope.ts";

const ones = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const tens = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const spokenNumber = new RegExp(`^(?:(bin)(?: |$))?(?:(?:(${ones.slice(2).join("|")}) )?(yüz)(?: |$))?(?:(${tens.slice(1).join("|")})(?: |$))?(${ones.slice(1).join("|")})?$`, "u");

export function parseTurkishMeasurement(raw: string) {
  const numeric = parseMeasurement(raw);
  if (Number.isFinite(numeric)) return numeric;
  if (raw === "sıfır") return 0;
  const found = spokenNumber.exec(raw);
  if (!found || !found.slice(1).some(Boolean)) return NaN;
  const [, thousands, hundreds, hundred, ten, digit] = found;
  return (thousands ? 1000 : 0) + (hundred ? (hundreds ? ones.indexOf(hundreds) : 1) * 100 : 0)
    + (ten ? tens.indexOf(ten) * 10 : 0) + (digit ? ones.indexOf(digit) : 0);
}
