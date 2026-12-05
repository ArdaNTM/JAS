import { normalizeDesignBrief } from "./designRevision.ts";

export const OFFICE_DESK_PLACEMENTS = [
  { id: "sol", label: "Sol", offset: -.5 },
  { id: "orta", label: "Varsayılan", offset: 0 },
  { id: "sağ", label: "Sağ", offset: .36 },
] as const;
export type OfficeDeskPlacement = typeof OFFICE_DESK_PLACEMENTS[number]["id"];
const marker = / · çalışma masası: (sol|sağ)$/;

export function officeDeskPlacement(target: string) {
  const match = marker.exec(target);
  return OFFICE_DESK_PLACEMENTS.find(item => item.id === match?.[1]) ?? OFFICE_DESK_PLACEMENTS[1];
}

export function targetWithOfficeDesk(target: string, placement: OfficeDeskPlacement): string {
  const base = target.replace(marker, "");
  return placement === "orta" ? base : base + " · çalışma masası: " + placement;
}

export function parseOfficeDeskPlacement(raw: string): OfficeDeskPlacement | null {
  if (raw.length > 120 || /[\r\n]/.test(raw)) return null;
  const text = normalizeDesignBrief(raw);
  if (/^(?:çalışma )?masasını sola taşı$/.test(text)) return "sol";
  if (/^(?:çalışma )?masasını sağa taşı$/.test(text)) return "sağ";
  if (/^(?:çalışma )?masasının yerini sıfırla$/.test(text)) return "orta";
  return null;
}
