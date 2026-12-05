import { useState } from "react";
import {
  compareCreativePartBoxes, PART_BOX_TOLERANCE, type AssembledPartBox, type CreativePartRelationship,
} from "./creativePartRelationship";

const labels = {
  separate: "Sınır kutuları ayrı",
  "within-tolerance": "Sınır kutuları tolerans içinde",
  overlap: "Sınır kutuları örtüşüyor",
} as const;
const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 });

export function CreativePartRelationshipResult({ result }: { result: CreativePartRelationship }) {
  return <div role="status">
    <strong>{labels[result.kind]}</strong>
    <dl>
      <dt>X / Y / Z eksenlerindeki boşluk</dt>
      <dd>{result.gaps.map(value => format.format(value)).join(" / ")} model birimi</dd>
      <dt>Kutular arası en kısa uzaklık</dt>
      <dd>{format.format(result.boxDistance)} model birimi</dd>
    </dl>
  </div>;
}

export default function CreativePartRelationshipReview({ primary, parts, boxes }: {
  primary: string;
  parts: readonly { id: string }[];
  boxes: ReadonlyMap<string, AssembledPartBox> | null;
}) {
  const [comparison, setComparison] = useState("");
  const result = boxes && comparison ? compareCreativePartBoxes(boxes, primary, comparison) : null;
  return <details>
    <summary>Parçaların konumunu karşılaştır</summary>
    <p>Birleşik sahnede <strong>{primary}</strong> ile ikinci parçanın eksenlere hizalı sınır kutularını karşılaştırır.</p>
    <label>İkinci parça
      <select value={comparison} disabled={!boxes?.has(primary)} onChange={event => setComparison(event.target.value)}>
        <option value="">Parça seç</option>
        {parts.filter(part => part.id !== primary).map(({ id }) =>
          <option value={id} key={id} disabled={!boxes?.has(id)}>{id}</option>)}
      </select>
    </label>
    {!boxes?.has(primary) && <p>Seçili parçanın sınır kutusu henüz hazır değil.</p>}
    {result && <CreativePartRelationshipResult result={result} />}
    <small>Tolerans: {format.format(PART_BOX_TOLERANCE)} model birimi. Kutu örtüşmesi gerçek yüzey teması,
      çarpışma veya fiziksel ölçü doğrulaması değildir.</small>
  </details>;
}
