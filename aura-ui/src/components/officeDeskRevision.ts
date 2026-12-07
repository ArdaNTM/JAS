export const ROOM_DESK_ID = "calisma-odasi-masa";
export const ROOM_DESK_LABEL = "Çalışma masası";
export const ROOM_FURNITURE_LABEL = "Mobilya ve yerleşim";
export const ROOM_LABEL = "İç mekân konsepti";
export const ROOM_DESK = { right: .55, left: -.54, z: -.77, width: 1.40, depth: .57, windowX: .47 } as const;

export type DeskSide = "right" | "left";
export type DeskRevision = Readonly<{ side: DeskSide; previous: DeskSide | null }>;
export const ORIGINAL_DESK: DeskRevision = Object.freeze({ side: "right", previous: null });

export function reviewDeskPlacement(base: DeskRevision, side: DeskSide) {
  return base.side === side || (side !== "left" && side !== "right") ? null : { base, side };
}
export type DeskPlacementReview = NonNullable<ReturnType<typeof reviewDeskPlacement>>;
export function applyDeskPlacement(current: DeskRevision, review: DeskPlacementReview) {
  const valid = current === review.base && reviewDeskPlacement(current, review.side);
  return valid ? { side: valid.side, previous: current.side } : current;
}
export function undoDeskPlacement(current: DeskRevision): DeskRevision {
  return current.previous ? { side: current.previous, previous: null } : current;
}

/** One local office operation. Never turns arbitrary directives into geometry edits. */
export function parseDeskPlacementIntent(raw: string): DeskSide | null {
  if (raw.length > 160 || /[\r\n]/.test(raw)) return null;
  const text = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:hey )?aura[ ,]+/, "").replace(/^lütfen /, "").replace(/,? lütfen$/, "");
  const match = /^(?:çalışma masasını|masayı) pencerenin (soluna|sağına) (?:al|taşı|koy|alır mısın|taşır mısın|koyar mısın)$/.exec(text);
  return match ? match[1] === "soluna" ? "left" : "right" : null;
}
