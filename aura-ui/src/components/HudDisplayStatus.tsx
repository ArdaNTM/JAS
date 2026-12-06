export type HudDisplayPosition = Readonly<{ index: number; total: number }>;

export default function HudDisplayStatus({ layerAvailable, primary, position }: {
  layerAvailable: boolean;
  primary?: boolean;
  position?: HudDisplayPosition | null;
}) {
  if (!layerAvailable) return <small>ÇEKİRDEK BEKLENİYOR</small>;
  const known = position && typeof primary === "boolean"
    && Number.isSafeInteger(position.index) && Number.isSafeInteger(position.total)
    && position.index >= 1 && position.index <= position.total;
  return <small title={known ? "AURA yerleşim sırası: soldan sağa, aynı hizadaysa yukarıdan aşağıya. Bu sayı Windows ekran numarası değildir." : undefined}>
    MASAÜSTÜ KATMANI{known && position ? " · " + (primary ? "Ana ekran" : "Ek ekran")
      + " · " + position.index + "/" + position.total : ""}
  </small>;
}
