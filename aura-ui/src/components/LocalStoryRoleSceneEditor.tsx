import { useEffect, useRef, useState } from "react";
import LocalStoryRoleSceneWitness from "./LocalStoryRoleSceneWitness";
import LocalStoryRoleRouteAudit from "./LocalStoryRoleRouteAudit";
import { STORY_CAST_TEXT_LIMITS, STORY_LAYOUTS } from "../spatial/storyCastDraft";
import {
  beginRoleCastSceneEdit, inspectRoleCastSceneEdit,
  type ApprovedRoleReference, type RoleCastSceneDraft, type RoleStoryReceipt,
} from "../spatial/storyRoleAdoption";
import { roleSceneImpact } from "../spatial/storyRoleSceneImpact";
import {
  readRoleSceneRevision, ROLE_SCENE_REVISION_BYTES, ROLE_SCENE_REVISION_FILE, writeRoleSceneRevision,
} from "../spatial/storyRoleSceneRevision";
import {
  previewRolePlacementRestore, restoreRoleSceneField, roleSceneRestoreLabel, type RoleSceneRestore,
} from "../spatial/storyRoleSceneRestore";

export default function LocalStoryRoleSceneEditor({ original, reference, download, close }: {
  original: RoleStoryReceipt; reference: ApprovedRoleReference;
  download: (bytes: ArrayBuffer, filename: string) => void; close: () => void;
}) {
  const [edit, setEdit] = useState(() => beginRoleCastSceneEdit(original));
  const [actorId, selectActor] = useState(original.characters[0].id);
  const [roomId, selectRoom] = useState(original.locations[0].id);
  const [ready, setReady] = useState<RoleStoryReceipt | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const epoch = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);
  const actorPicker=useRef<HTMLSelectElement>(null);
  const roomPicker=useRef<HTMLSelectElement>(null);
  const actorNameInput=useRef<HTMLInputElement>(null);
  const actorRoomInput=useRef<HTMLSelectElement>(null);
  const roomNameInput=useRef<HTMLInputElement>(null);
  const roomLayoutInput=useRef<HTMLSelectElement>(null);
  const hookInput=useRef<HTMLTextAreaElement>(null);
  const result = useRef<HTMLElement>(null);
  const actor = original.characters.find(item => item.id === actorId)!;
  const room = edit.rooms[roomId];
  const originalRoom = original.locations.find(item=>item.id===roomId)!;
  const impact = roleSceneImpact(original,edit);
  const titleOf = (id:string) => edit.rooms[id].label || id;
  const placementRestore=previewRolePlacementRestore(original,edit,actorId);
  useEffect(() => { title.current?.focus(); return () => { epoch.current++; }; }, []);
  useEffect(() => { if (ready) result.current?.focus(); }, [ready]);

  function invalidate() {
    epoch.current++;
    setReady(null);
    setError("");
    setNotice("");
    setBusy(false);
  }
  function changeActor(patch: Partial<RoleCastSceneDraft["actors"][string]>) {
    invalidate();
    setEdit(old => ({ ...old, actors: { ...old.actors, [actorId]: { ...old.actors[actorId], ...patch } } }));
  }
  function changeRoom(patch: Partial<RoleCastSceneDraft["rooms"][string]>) {
    invalidate();
    setEdit(old => ({ ...old, rooms: { ...old.rooms, [roomId]: { ...old.rooms[roomId], ...patch } } }));
  }
  function selectAffected(scope:"actor"|"room",id:string) {
    if(scope==="actor") {
      selectActor(id);
      actorPicker.current?.focus();
    } else {
      selectRoom(id);
      roomPicker.current?.focus();
    }
  }
  function restore(choose:RoleSceneRestore) {
    try {
      const restored=restoreRoleSceneField(original,edit,choose);
      if(restored===edit)return;
      invalidate();
      setEdit(restored);
      setNotice("Yalnız seçili alan kaynaktaki değerine döndü. Diğer düzenlemeler korundu.");
      if(choose.scope==="actor") {
        (choose.field==="name"?actorNameInput:actorRoomInput).current?.focus();
      } else {
        const input=choose.field==="label"?roomNameInput:choose.field==="kind"?roomLayoutInput:hookInput;
        input.current?.focus();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Seçili alan kaynağa döndürülemedi.");
    }
  }
  function restoreControl(choose:RoleSceneRestore, changed:boolean) {
    if(!changed)return null;
    const label=roleSceneRestoreLabel(choose);
    return <button type="button" className="astral-pill" aria-label={label}
      onClick={()=>restore(choose)}>{label}</button>;
  }
  function saveLocalDraft() {
    try {
      download(writeRoleSceneRevision(original,edit),ROLE_SCENE_REVISION_FILE);
      setError("");
      setNotice("Düzenleme taslağı indirildi. Bu dosya yeni üretim kaynağı veya onay değildir.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Düzenleme taslağı yazılamadı.");
    }
  }
  async function reopenLocalDraft(file:File|undefined) {
    if (!file) return;
    invalidate();
    const ticket=epoch.current;
    if(file.size<1 || file.size>ROLE_SCENE_REVISION_BYTES) {
      setError("Düzenleme dosyası boş veya 48 KiB sınırının dışında.");
      return;
    }
    setBusy(true);
    try {
      const bytes=await file.arrayBuffer();
      if(ticket!==epoch.current)return;
      if(bytes.byteLength!==file.size)throw Error("Düzenleme dosyasının boyutu okunurken değişti.");
      setEdit(readRoleSceneRevision(bytes,original));
      setNotice("Düzenleme taslağı açıldı. Yeni kadro kaynağını tekrar incele.");
    } catch (reason) {
      if(ticket===epoch.current)setError(reason instanceof Error ? reason.message : "Düzenleme dosyası okunamadı.");
    } finally { if(ticket===epoch.current)setBusy(false); }
  }
  async function review() {
    invalidate();
    const ticket = epoch.current;
    setBusy(true);
    try {
      const proposed = await inspectRoleCastSceneEdit(original, reference, edit);
      if (ticket === epoch.current) setReady(proposed);
    } catch (reason) {
      if (ticket === epoch.current) setError(reason instanceof Error ? reason.message : "Düzenlenen kadro incelenemedi.");
    } finally { if (ticket === epoch.current) setBusy(false); }
  }
  return <section aria-label="Kadro ve mekân düzenleme" className="story-passage-editor">
    <h5 tabIndex={-1} ref={title}>Kadro ve mekân düzenleme</h5>
    <p>{original.characters.length} karakter ve {original.locations.length} mekân.
      Oyuncu görevleri, amaçlar, kimlikler ve öykü başlangıcı değişmez.</p>
    <fieldset>
      <legend>Yarım kalan düzenlemeyi sürdür</legend>
      <label className="aura-stage-field">Yerel kadro düzenlemesi dosyası
        <input aria-label="Yerel kadro düzenlemesi dosyası" type="file" accept=".json,application/json"
          onChange={event=>{
            const file=event.currentTarget.files?.[0];
            event.currentTarget.value="";
            void reopenLocalDraft(file);
          }} />
      </label>
      <button className="astral-pill" type="button" onClick={saveLocalDraft}>Düzenleme taslağını kaydet</button>
      <p>Bu küçük dosya yalnız değişiklikleri taşır. Açılan kadro ve rol dosyası aynı olmalı;
        geçerli bir dosyayı açmak ekrandaki değişikliklerin yerine geçer. İzin geri yüklenmez.</p>
    </fieldset>
    <fieldset>
      <legend>Karakteri yerleştir</legend>
      <label className="aura-stage-field">Düzenlenecek karakter
        <select ref={actorPicker} aria-label="Düzenlenecek karakter" value={actorId} onChange={event => selectActor(event.currentTarget.value)}>
          {original.characters.map(({id}) => <option key={id} value={id}>{edit.actors[id].name} · {id}</option>)}
        </select>
      </label>
      <p><strong>{actor.role}</strong> · {actor.goal}</p>
      <p>İlk taslak: {actor.name} · {original.locations.find(item=>item.id===actor.location)?.label}</p>
      <p>Şimdiki taslak: {edit.actors[actorId].name||"Adı henüz yazılmadı"} · {titleOf(edit.actors[actorId].location)}</p>
      <label className="aura-stage-field">Karakterin yeni adı
        <input ref={actorNameInput} aria-label="Karakterin yeni adı" value={edit.actors[actorId].name} maxLength={STORY_CAST_TEXT_LIMITS.name * 2}
          onChange={event => changeActor({name: event.currentTarget.value})} />
      </label>
      {restoreControl({scope:"actor",id:actorId,field:"name"},edit.actors[actorId].name!==actor.name)}
      <label className="aura-stage-field">Karakterin mekânı
        <select ref={actorRoomInput} aria-label="Karakterin mekânı" value={edit.actors[actorId].location} onChange={event => changeActor({location: event.currentTarget.value})}>
          {original.locations.map(({id}) => <option key={id} value={id}>{edit.rooms[id].label} · {id}</option>)}
        </select>
      </label>
      {placementRestore&&<>
        <p>Kaynaktaki mekâna dönerse {titleOf(placementRestore.from)}: {placementRestore.fromCount} → {placementRestore.fromCount-1},
          {" "}{titleOf(placementRestore.to)}: {placementRestore.toCount} → {placementRestore.toCount+1} karakter.
          {placementRestore.emptyAfter&&" Ayrıldığı mekân boş kalır; yeni bir karakter yerleştirmeden üretim kaynağı hazırlanamaz."}</p>
        {restoreControl({scope:"actor",id:actorId,field:"location"},true)}
      </>}
    </fieldset>
    <fieldset>
      <legend>Mekânı düzenle</legend>
      <label className="aura-stage-field">Düzenlenecek mekân
        <select ref={roomPicker} aria-label="Düzenlenecek mekân" value={roomId} onChange={event => selectRoom(event.currentTarget.value)}>
          {original.locations.map(({id}) => <option key={id} value={id}>{edit.rooms[id].label} · {id}</option>)}
        </select>
      </label>
      <label className="aura-stage-field">Mekânın yeni adı
        <input ref={roomNameInput} aria-label="Mekânın yeni adı" value={room.label} maxLength={STORY_CAST_TEXT_LIMITS.label * 2}
          onChange={event => changeRoom({label: event.currentTarget.value})} />
      </label>
      {restoreControl({scope:"room",id:roomId,field:"label"},room.label!==originalRoom.label)}
      <label className="aura-stage-field">Mekânın 3B düzeni
        <select ref={roomLayoutInput} aria-label="Mekânın 3B düzeni" value={room.kind} onChange={event => changeRoom({kind: event.currentTarget.value as typeof room.kind})}>
          {Object.entries(STORY_LAYOUTS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {restoreControl({scope:"room",id:roomId,field:"kind"},room.kind!==originalRoom.kind)}
      <label className="aura-stage-field">Mekânda geçen olay
        <textarea ref={hookInput} aria-label="Mekânda geçen olay" value={room.hook} maxLength={STORY_CAST_TEXT_LIMITS.hook * 2}
          onChange={event => changeRoom({hook: event.currentTarget.value})} />
      </label>
      {restoreControl({scope:"room",id:roomId,field:"hook"},room.hook!==originalRoom.hook)}
    </fieldset>
    <section aria-label="Kadro ve mekân değişikliklerinin etkisi">
      <h5>Önce ve sonra</h5>
      <p>{impact.affected} mekân etkileniyor · {impact.relocation.length} karakter taşınıyor · {impact.geometry} 3B düzen değişiyor.</p>
      <ul aria-label="Mekânlara göre karakter dağılımı">
        {impact.rooms.map(item=><li key={item.id}>
          <strong>{titleOf(item.id)}</strong> · {item.beforeCount} → {item.afterCount} karakter
          {item.afterCount===0&&<p>Bu mekân boş; yeni kadro kaynağı için en az bir karakter yerleştir.</p>}
          {item.title&&<p>Mekân adı: {item.before.label} → {titleOf(item.id)}</p>}
          {item.geometry&&<p>3B düzen: {STORY_LAYOUTS[item.before.kind]} → {STORY_LAYOUTS[item.after.kind]}</p>}
          {item.story&&<p>Öykü olayı: {item.before.hook} → {item.after.hook || "Henüz yazılmadı"}</p>}
          {item.departures.length>0&&<p>Ayrılan: {item.departures.map(item=>item.name+" → "+titleOf(item.room)).join(", ")}</p>}
          {item.arrivals.length>0&&<p>Gelen: {item.arrivals.map(item=>item.name+" ← "+titleOf(item.room)).join(", ")}</p>}
          {item.renames.length>0&&<p>Adı değişen: {item.renames.map(item=>item.before+" → "+(item.after||"Henüz yazılmadı")).join(", ")}</p>}
          {item.affected&&<div className="story-passage-actions">
            <button type="button" className="astral-pill" onClick={()=>selectAffected("room",item.id)}>
              {titleOf(item.id)} · {item.id} mekânını düzenle
            </button>
            {Array.from(new Set([...item.arrivals,...item.departures,...item.renames].map(actor=>actor.id)))
              .map(actorId=><button type="button" className="astral-pill" key={actorId}
                onClick={()=>selectAffected("actor",actorId)}>
                {edit.actors[actorId].name||"Adsız karakter"} · {actorId} karakterini düzenle
              </button>)}
          </div>}
        </li>)}
      </ul>
      <p>Bu bir düzenleme özeti. Mevcut Blender veya Godot dosyaları değişmez. Yeni kaynaktan üretim için önceki paket onayları kullanılamaz.</p>
    </section>
    <div className="story-passage-actions">
      <button className="astral-pill" type="button" disabled={busy} onClick={() => void review()}>
        {busy ? "Yeni kaynak inceleniyor…" : "Düzenlenen kadroyu incele"}
      </button>
      <button className="astral-pill" type="button" onClick={close}>Düzenlemeyi kapat</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {ready && <section tabIndex={-1} aria-label="İncelenen yeni kadro kaynağı" ref={result}>
      <p>{ready.characters.length} karakter · {ready.locations.length} mekân. Ayrı Blender üretim onayı gerekir.</p>
      <dl className="aura-stage-receipt">
        <dt>Yeni kadro kaynağının izi (SHA-256)</dt><dd><code>{ready.sha}</code></dd>
        <dt>Korunan rol dosyasının izi (SHA-256)</dt><dd><code>{ready.roleSha}</code></dd>
      </dl>
      <button className="astral-pill" type="button"
        onClick={() => download(ready.bytes, "duzenlenen-kadro-kaynagi.json")}>Düzenlenen kadro kaynağını indir</button>
      {original.kind==="proje"&&ready.kind==="proje"&&<>
        <LocalStoryRoleSceneWitness key={original.sha+ready.sha+reference.roleSha} previous={original} next={ready} roles={reference} actorId={actorId} />
        <LocalStoryRoleRouteAudit key={"rota-"+original.sha+ready.sha+reference.roleSha} previous={original} next={ready} roles={reference} />
      </>}
    </section>}
  </section>;
}
