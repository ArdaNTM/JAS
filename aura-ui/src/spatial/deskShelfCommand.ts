import { reviewDeskShelfDimensions, SAMPLE_SHELF, type DeskShelf, type ShelfEdit } from "./deskShelf.ts";
import type { GeometryRevisionHistory } from "./geometryRevisionHistory.ts";
import { parseMeasurement } from "./orthographicEnvelope.ts";

export const SHELF_COMMAND_FIELDS = {
  width: { phrase: "genişliğini", label: "Tabla genişliği" },
  depth: { phrase: "derinliğini", label: "Tabla derinliği" },
  clearHeight: { phrase: "alt yüksekliğini", label: "Raf altı yüksekliği" },
  thickness: { phrase: "parça kalınlığını", label: "Parça kalınlığı" },
  inset: { phrase: "destek payını", label: "İki desteğin kenardan payı" },
} as const;

export type ShelfDimensionCommand = Readonly<{ field: keyof ShelfEdit; millimetres: number }>;
const phrases = Object.entries(SHELF_COMMAND_FIELDS) as [keyof ShelfEdit, typeof SHELF_COMMAND_FIELDS[keyof ShelfEdit]][];
const commandSyntax = new RegExp(
  `^(?:temsili masa |masa )?rafın (${phrases.map(([, field]) => field.phrase).join("|")}) ([0-9.,]+|[\\p{L} ]+?) ?(?:mm|milimetre) (?:yap|olarak ayarla)$`, "u",
);
const ones = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const tens = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const spokenNumber = new RegExp(`^(?:(bin)(?: |$))?(?:(?:(${ones.slice(2).join("|")}) )?(yüz)(?: |$))?(?:(${tens.slice(1).join("|")})(?: |$))?(${ones.slice(1).join("|")})?$`, "u");

export function parseShelfMeasurement(raw: string) {
  const numeric = parseMeasurement(raw);
  if (Number.isFinite(numeric)) return numeric;
  if (raw === "sıfır") return 0;
  const found = spokenNumber.exec(raw);
  if (!found || !found.slice(1).some(Boolean)) return NaN;
  const [, thousands, hundreds, hundred, ten, digit] = found;
  return (thousands ? 1000 : 0) + (hundred ? (hundreds ? ones.indexOf(hundreds) : 1) * 100 : 0)
    + (ten ? tens.indexOf(ten) * 10 : 0) + (digit ? ones.indexOf(digit) : 0);
}

/** A closed, single-sentence grammar with an explicit shelf, dimension and unit. */
export function parseShelfDimensionCommand(input: string): ShelfDimensionCommand | null {
  if (input.length > 128 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input)) return null;
  const text = input.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/^aura(?: *[,.:] *| +)/u, "")
    .replace(/[.!?…]+$/u, "").trimEnd().replace(/ +/gu, " ");
  const match = commandSyntax.exec(text);
  if (!match) return null;
  const field = phrases.find(([, value]) => value.phrase === match[1])?.[0];
  const millimetres = parseShelfMeasurement(match[2]);
  return field && Number.isFinite(millimetres) ? Object.freeze({ field, millimetres }) : null;
}

type ShelfHistory = GeometryRevisionHistory<DeskShelf>;
export type ShelfCommandPreview = Readonly<{
  base: ShelfHistory;
  command: ShelfDimensionCommand;
  before: number;
  next: ShelfHistory;
  geometry: DeskShelf;
}>;

export function previewShelfDimensionCommand(base: ShelfHistory, command: ShelfDimensionCommand): ShelfCommandPreview | null {
  if (!Object.hasOwn(SHELF_COMMAND_FIELDS, command.field)) return null;
  const current = base.current?.dimensions ?? SAMPLE_SHELF;
  if (current[command.field] === command.millimetres) return null;
  const baseline = base.current ? base : reviewDeskShelfDimensions(base, SAMPLE_SHELF);
  if (!baseline) return null;
  const next = reviewDeskShelfDimensions(baseline, { ...current, [command.field]: command.millimetres });
  if (!next?.current) return null;
  return Object.freeze({ base, command, before: current[command.field], next, geometry: next.current });
}

export function confirmShelfDimensionCommand(base: ShelfHistory, preview: ShelfCommandPreview): ShelfHistory | null {
  return base === preview.base ? preview.next : null;
}

export function formatShelfDimensionCommand(command: ShelfDimensionCommand) {
  return `Rafın ${SHELF_COMMAND_FIELDS[command.field].phrase} ${String(command.millimetres).replace(".", ",")} mm yap`;
}
