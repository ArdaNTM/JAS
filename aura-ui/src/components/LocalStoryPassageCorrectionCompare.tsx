import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import {
  correctionPlacementReview, type CorrectionPlacement,
} from "../spatial/storyRoleRouteCorrection";
import type { RoleRouteCorrection } from "../spatial/storyRoleRouteCorrection";
import type { ProjectPassageDraft } from "../spatial/storyProjectPassage";

function Placement({title,value}:{title:string;value:CorrectionPlacement}) {
  const prior=value.previous;
  return <section aria-label={title} className="story-passage-end">
    <h6>{title}</h6>
    <dl className="aura-stage-receipt">
      <dt>Önceki onaylı işaret</dt>
      <dd>{prior.name} · <code>{prior.scene.id}</code> · {prior.x} / {prior.depth} cm</dd>
      <dt>Yeni teslimde yazılan işaret</dt>
      <dd>{value.current.name||"Henüz seçilmedi"} · {value.scene?<code>{value.scene}</code>:"Dilim seçilmedi"}
        {" · "}{value.coordinates?value.coordinates.join(" / ")+" cm":"Konum tamamlanmadı"}</dd>
    </dl>
    {value.scene&&<p>{value.relation==="same-slice"?"Mekân dilimi kimliği aynı; teslim farklı."
      :value.relation==="same-room"?"Mekân kimliği aynı, paket dilimi farklı."
      :"Yeni işaret başka bir mekânda."}</p>}
    {value.coordinates&&<p>{value.sameNumbers?
       "Sayılar eskiyle aynı. Bu, yeni zeminin ve çarpışmanın doğrulandığı anlamına gelmez.":
       "Yeni koordinatlar önceki işaretin sayılarıyla aynı değil."}</p>}
  </section>;
}

export default function LocalStoryPassageCorrectionCompare({draft,reference,proof,reviewed,change}:{
  draft:ProjectPassageDraft;reference:RoleRouteCorrection;proof:CheckedStoryProject;
  reviewed:boolean;change:(reviewed:boolean)=>void;
}) {
  const review=correctionPlacementReview(draft,reference,proof);
  return <section className="story-passage-editor" aria-label="Yeni eşik konumlarının karşılaştırması">
    <h6>Yeni eşik konumlarının karşılaştırması</h6>
    <div className="story-passage-ends">
      <Placement title="Çıkışın önceki ve yeni konumu" value={review.exit} />
      <Placement title="Varışın önceki ve yeni konumu" value={review.arrival} />
    </div>
    <p>{review.sameActor?"Önceki rotanın aynı karakteri seçildi.":"Önceki rotanın karakteri henüz seçilmedi veya farklı bir karakter seçildi."}</p>
    {!review.complete&&<p>Karşılaştırmayı tamamlamak için iki farklı pakette işaret adlarını, yeni koordinatları ve çıkış oyuncusunu seç.</p>}
    <label className="story-passage-permit">
      <input type="checkbox" checked={reviewed} disabled={!review.complete} onChange={event=>change(event.currentTarget.checked)} />
      Yeni eşik adlarını ve konumlarını önceki işaretlerle karşılaştırdım
    </label>
    <p>Bu yalnız taslak karşılaştırmasıdır. Godot’ta yürüyüş ve çarpışma denemesi ayrıca yapılır.</p>
  </section>;
}
