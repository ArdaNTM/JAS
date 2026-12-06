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

export function parseTurkishMeasure(value: string): string | null {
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
