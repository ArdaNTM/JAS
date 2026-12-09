import { useEffect, useRef, useState } from "react";
import type { ApprovedRoleReference, RoleStoryReceipt } from "../spatial/storyRoleAdoption";
import { STORY_LAYOUTS } from "../spatial/storyCastDraft";
import { combineRoleSceneWitnesses, inspectRoleSceneWitness, ROLE_SCENE_WITNESS_BYTES, type RoleSceneWitness } from "../spatial/storyRoleSceneWitness";

export default function LocalStoryRoleSceneWitness({ previous, next, roles, actorId }: {
  previous:RoleStoryReceipt; next:RoleStoryReceipt; roles:ApprovedRoleReference; actorId:string;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [expected,setExpected]=useState("");
  const [parts,setParts]=useState<readonly RoleSceneWitness[]>([]);
  const [selected,setSelected]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const epoch=useRef(0);
  const selector=useRef<HTMLSelectElement>(null);
  const uploader=useRef<HTMLInputElement>(null);
  const proof=combineRoleSceneWitnesses(parts,roles);
  const active=proof?.people.find(person=>person.id===selected);
  const enabled=expected.trim().length===64&&file!==null&&!busy;
  useEffect(()=>()=>{epoch.current++;},[]);
  useEffect(()=>{ if(parts.length)selector.current?.focus(); },[parts]);

  function invalidate() {
    epoch.current++;
    setBusy(false);
    setError("");
  }
  async function check() {
    if(!file||!enabled)return;
    invalidate();
    const ticket=epoch.current;
    try {
      if(file.size<1||file.size>ROLE_SCENE_WITNESS_BYTES)throw Error("Tanık dosyası boş veya 56 KiB sınırının dışında.");
      setBusy(true);
      const bytes=await file.arrayBuffer();
      if(ticket!==epoch.current)return;
      if(bytes.byteLength!==file.size)throw Error("Tanık dosyası okunurken boyutu değişti.");
      const result=await inspectRoleSceneWitness(bytes,expected.trim(),previous,next,roles);
      if(ticket!==epoch.current)return;
      const combined=combineRoleSceneWitnesses([...parts,result],roles);
      setParts([...parts,result]);
      setSelected(combined?.people.some(person=>person.id===selected)?selected:result.people[0].id);
    } catch (reason) {
      if(ticket===epoch.current)setError(reason instanceof Error?reason.message:"Sahne tanığı incelenemedi.");
    } finally { if(ticket===epoch.current)setBusy(false); }
  }
  function removeWitness(digest:string) {
    invalidate();
    const remaining=parts.filter(item=>item.digest!==digest);
    const combined=combineRoleSceneWitnesses(remaining,roles);
    setParts(remaining);
    setSelected(combined?.people.some(person=>person.id===selected)?selected:combined?.people[0].id||"");
    if(!remaining.length)uploader.current?.focus();
  }
  return <section aria-label="Önceki ve yeni Godot sahnesini doğrula" className="story-passage-editor">
    <h5>Önceki ve yeni Godot sahnesini doğrula</h5>
    <p>Her iki projeyi ayrı ayrı ürettikten sonra yerel <code>story_role_scene_witness.py</code> komutuna
      önceki ve yeni kadro dosyasını, kendi kaynak ve teslim izleriyle ver. İncelenecek her kimliği
      <code> --karakter</code> ile seç. Komut gerçek teslim dosyalarını çevrimdışı okur; Godot otomatik açılmaz.</p>
    <details>
      <summary>Yerel komut ve gerekli dosyalar</summary>
      <p>Dosya ve klasör adlarını kendi yerel yollarınla, teslim izlerini üretim sonunda kaydettiklerinle değiştir.
        Başka bir karakter için aynı <code>--karakter</code> seçeneğini yeniden ekleyebilirsin.</p>
      <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{[
        "python core/scripts/story_role_scene_witness.py",
        `--oyku "OYKU.txt" --oyku-onayi ${roles.sourceSha}`,
        `--rol-plani "ROLLER.json" --rol-onayi ${roles.roleSha}`,
        `--onceki-plan "ONCEKI.json" --onceki-kaynak-onayi ${previous.sha}`,
        '--onceki-studyo "ONCEKI-GODOT" --onceki-teslim-onayi ONCEKI_TESLIM_IZI',
        `--sonraki-plan "YENI.json" --sonraki-kaynak-onayi ${next.sha}`,
        '--sonraki-studyo "YENI-GODOT" --sonraki-teslim-onayi YENI_TESLIM_IZI',
        `--karakter ${actorId} --cikti "aura-sahne-tanigi.json"`,
      ].join(" ")}</pre>
    </details>
    <p>Tanık dosyalarını ayrı ayrı ekle. Daha çok karakter için aynı iki teslimden ek tanık üret;
      her dosyada en çok 12 seçili karakter vardır. Tarayıcı yalnız açık öyküyle karşılaştırır, çalıştırma izni vermez.</p>
    <label className="aura-stage-field">Yerel Godot sahne tanığı
      <input ref={uploader} aria-label="Yerel Godot sahne tanığı" type="file" accept=".json,application/json" onChange={event=>{
        invalidate();
        setFile(event.currentTarget.files?.[0]??null);
        event.currentTarget.value="";
      }} />
    </label>
    <label className="aura-stage-field">Komuttan kaydedilen tanık izi
      <input aria-label="Komuttan kaydedilen tanık izi" maxLength={70} value={expected} onChange={event=>{
        invalidate();setExpected(event.currentTarget.value);
      }} />
    </label>
    <button className="astral-pill" type="button" disabled={!enabled} onClick={()=>void check()}>
      {busy?"Sahne tanığı karşılaştırılıyor…":"Godot sahne tanığını karşılaştır"}
    </button>
    {error&&<p role="alert">{error}</p>}
    {proof&&<div>
      <p role="status">{proof.people.length} seçili karakter iki ayrı kadro ve Godot teslimiyle eşleşti.</p>
      <details>
        <summary>Eklenen tanık dosyaları ({proof.parts.length})</summary>
        <ol aria-label="Bağımsız doğrulanan tanıklar">
          {proof.parts.map((part,index)=><li key={part.digest}>
            <p>{index+1}. tanık · {part.people.join(", ")}</p>
            <code>{part.digest}</code>
            <div className="story-passage-actions">
              <button type="button" className="astral-pill" onClick={()=>removeWitness(part.digest)}>
                {index+1}. tanığı çıkar
              </button>
            </div>
          </li>)}
        </ol>
      </details>
      <label className="aura-stage-field">İncelenecek tanık karakteri
        <select ref={selector} aria-label="İncelenecek tanık karakteri" value={selected}
          onChange={event=>setSelected(event.currentTarget.value)}>
          {proof.people.map(person=><option key={person.id} value={person.id}>{person.after.actor} · {person.id}</option>)}
        </select>
      </label>
    </div>}
    {proof&&active&&<section aria-label="Karakterin iki doğrulanmış sahnesi">
      <h6>{active.id} · {active.role}</h6>
      <p>{active.goal}</p>
      <p>{active.before.room!==active.after.room?"Karakter farklı bir mekâna taşındı."
        :active.before.scene!==active.after.scene?"Aynı mekânın farklı bir üretim diliminde."
        :"Karakter aynı mekân diliminde kaldı."}</p>
      <div className="story-passage-ends">
        {([[proof.before,active.before,"Önceki Godot sahnesi"],[proof.after,active.after,"Yeni Godot sahnesi"]] as const)
          .map(([record,actor,title])=><section aria-label={title} key={record.receiptSha} className="story-passage-end">
            <h6>{title}</h6>
            <p>{actor.actor} · {actor.roomName} ({STORY_LAYOUTS[actor.layout]})</p>
            <p>Paket {actor.batch} · <code>{actor.scene}</code></p>
            <p>{actor.cast.length} karakter · {actor.bones} kemik · {actor.meshes} mekân ağı</p>
            <p>Klipler: {actor.clips.join(", ")}</p>
            <details>
              <summary>Kesin sahne ve teslim izleri</summary>
              <dl className="aura-stage-receipt">
                <dt>Teslim</dt><dd><code>{record.receiptSha}</code></dd>
                <dt>Sahne dosyası</dt><dd><code>{actor.packedSceneSha}</code></dd>
                <dt>Karakter dosyası</dt><dd><code>{actor.packedActorSha}</code></dd>
              </dl>
            </details>
          </section>)}
      </div>
      <p>Godot’ta ilgili teslimi kendin aç. <strong>Proje kadrosu</strong> listesinden yukarıdaki kesin
        karakteri seçtiğinde o teslimin doğrulanmış sahnesi açılır. Başka teslimden eşik onayı taşınmaz.</p>
    </section>}
  </section>;
}
