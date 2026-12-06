import { reviewContourVertex, type ContourRevision, type ContourVertexReview } from "./localContourRevision.ts";
import { parseTurkishMeasure } from "./turkishMeasure.ts";

type ContourCommandReview =
  Readonly<{ kind: "format" | "target" }> |
  Readonly<{ kind: "coordinates"; x: string; y: string; review: ContourVertexReview }>;

const command = /^(?:seçili|([1-9]|1[0-6])\.) köşeyi x (.+?) y (.+?) (?:mm|milimetreye) (?:taşı|ayarla)$/u;

/** In the local editor only: one selected corner, two axes, explicit millimetres. */
export function reviewContourVertexCommand(current: ContourRevision, selected: number, raw: string): ContourCommandReview {
  if (raw.length > 150 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return { kind: "format" };
  const clean = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/ +/gu, " ").replace(/[.!?]$/u, "");
  const found = command.exec(clean);
  if (!found) return { kind: "format" };
  const [, ordinal, xWords, yWords] = found;
  if (!Number.isInteger(selected) || selected < 0 || selected >= current.current.points.length ||
      (ordinal && Number(ordinal) !== selected + 1)) return { kind: "target" };
  const x = parseTurkishMeasure(xWords), y = parseTurkishMeasure(yWords);
  if (x === null || y === null) return { kind: "format" };
  return { kind: "coordinates", x, y, review: reviewContourVertex(current, selected, x, y) };
}
