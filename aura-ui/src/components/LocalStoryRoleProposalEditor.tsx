import { useEffect, useId, useRef, useState } from "react";
import type { RoleSuggestion } from "../spatial/storyRoleAdoption";
import {
  ROLE_REVISION_FIELDS, ROLE_REVISION_FILE, ROLE_REVISION_DRAFT_FILE, ROLE_REVISION_DRAFT_LIMIT,
  candidateRoles, inspectRoleRevision, exportRoleRevisionDraft, restoreRoleRevisionDraft,
  remainingLongRoles, type RoleEdits, type RoleRevision, type RevisedRoleField,
} from "../spatial/storyRoleProposalRevision";

type Props=Readonly<{
  selected:RoleSuggestion; original:ArrayBuffer; source:string; requested?:number;
  download:(bytes:ArrayBuffer,name:string)=>void; apply:(bytes:ArrayBuffer)=>void; close:()=>void;
}>;
const order=Object.keys(ROLE_REVISION_FIELDS) as RevisedRoleField[];

export default function LocalStoryRoleProposalEditor({selected,original,source,requested,download,apply,close}:Props) {
  const [edits,setEdits]=useState<RoleEdits>(new Map());
  const [rationale,setRationale]=useState(selected.rationale);
  const [roleId,setRoleId]=useState(()=>remainingLongRoles(selected.roles)[0]?.kimlik??selected.roles[0].kimlik);
  const [review,setReview]=useState<RoleRevision|null>(null);
  const [accepted,setAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const fileInput=useRef<HTMLInputElement>(null);
  const rolePicker=useId();
  const heading=useRef<HTMLHeadingElement>(null);
  const resultHeading=useRef<HTMLHeadingElement>(null);
  const turn=useRef(0);
  const preview=candidateRoles(selected,edits,rationale);
  const remaining=remainingLongRoles(preview.roles);
  const index=selected.roles.findIndex(item=>item.kimlik===roleId);
  const originalRole=selected.roles[index];
  const draft=edits.get(roleId)??originalRole;
  const changed=order.some(key=>draft[key]!==originalRole[key]);
  useEffect(()=>{
    heading.current?.focus();
    return ()=>{turn.current++;};
  },[]);
  function retire() {
    turn.current++;
    setReview(null);
    setError("");
    setNotice("");
    setAccepted(false);
    setBusy(false);
  }
  function update(value:string,name:RevisedRoleField) {
    retire();
    setEdits(current=>{
      const next=new Map(current);
      const revised={...draft,[name]:value};
      if(order.every(key=>revised[key]===originalRole[key]))next.delete(roleId);
      else next.set(roleId,revised);
      return next;
    });
  }
  function restoreRole() {
    retire();
    setEdits(current=>{
      const next=new Map(current);
      next.delete(roleId);
      return next;
    });
  }
  async function draftFile(action:"save"|"open",file?:File|null) {
    if(action==="open"&&!file)return;
    retire();
    const ticket=turn.current;
    setBusy(true);
    try {
      if(action==="save") {
        const bytes=await exportRoleRevisionDraft(original,source,requested,edits,rationale);
        if(turn.current!==ticket)return;
        download(bytes,ROLE_REVISION_DRAFT_FILE);
        setNotice("Düzenleme taslağı kaydedildi. Henüz hiçbir rol onaylanmadı.");
      } else {
        if(!file?.size||file.size>ROLE_REVISION_DRAFT_LIMIT) throw Error("Düzenleme taslağı boş veya boyut sınırını aşıyor.");
        const opened=await restoreRoleRevisionDraft(await file.arrayBuffer(),original,source,requested);
        if(turn.current!==ticket)return;
        setEdits(opened.edits);
        setRationale(opened.rationale);
        setNotice("Düzenleme taslağı açıldı. Önceki inceleme ve onaylar aktarılmadı.");
      }
    } catch (reason) {
      if(turn.current===ticket) setError(reason instanceof Error?reason.message:"Düzenleme taslağı işlenemedi.");
    } finally {if(turn.current===ticket)setBusy(false);}
  }
  async function inspect() {
    retire();
    const ticket=turn.current;
    setBusy(true);
    try {
      const current=await inspectRoleRevision(original,source,requested,edits,rationale);
      if(turn.current!==ticket)return;
      setReview(current);
      requestAnimationFrame(()=>resultHeading.current?.focus());
    } catch (reason) {
      if(turn.current===ticket)setError(reason instanceof Error?reason.message:"Rol düzenlemesi yerelde doğrulanamadı.");
    } finally {if(turn.current===ticket)setBusy(false);}
  }
  return <section aria-label="Rol önerisini düzenle">
    <h5 tabIndex={-1} ref={heading}>Rol önerisini düzenle</h5>
    <p>{selected.roles.length} rolün sırası ve kimlikleri korunur. Yalnız metin değişir.
      Modelin özgün dosyası değiştirilmez. Ayrı rol seçimi yapmadan kadro hazırlanmaz.</p>
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={busy||(!edits.size&&rationale===selected.rationale)}
        onClick={()=>void draftFile("save")}>Rol düzenleme taslağını kaydet</button>
      <button className="astral-pill" type="button" disabled={busy}
        onClick={()=>fileInput.current?.click()}>Rol düzenleme taslağını aç</button>
      <input ref={fileInput} hidden aria-label="Rol düzenleme taslağı dosyası" type="file" accept=".json,application/json"
        onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";void draftFile("open",file);}} />
    </div>
    {notice&&<p role="status">{notice}</p>}
    <button className="astral-pill" type="button" onClick={()=>download(original,"ozgun-rol-onerisi.json")}>Özgün rol dosyasını indir</button>
    <div className="aura-stage-field">
      <label htmlFor={rolePicker}>Düzenlenecek önerilen rol</label>
      <select id={rolePicker} value={roleId} onChange={event=>setRoleId(event.currentTarget.value)}>
        {selected.roles.map((item,i)=><option key={item.kimlik} value={item.kimlik}>
          {i+1}. {item.rol}{edits.has(item.kimlik)?" (düzenlendi)":""}
        </option>)}
      </select>
    </div>
    {remaining.length>0&&<div role="status">
      <p>{remaining.length} rol adı 74 karakteri aşıyor. Hepsi kısaltılmadan kadroya aktarılamaz.</p>
      {remaining[0].kimlik!==roleId&&<button className="astral-pill" type="button"
        onClick={()=>setRoleId(remaining[0].kimlik)}>İlk uzun role geç</button>}
    </div>}
    <fieldset>
      <legend>{index+1}. rol · {roleId}</legend>
      {order.map(key=>{
        const {label,max}=ROLE_REVISION_FIELDS[key];
        const length=Array.from(draft[key]).length;
        return <label key={key} className="aura-stage-field">{label}
          <textarea value={draft[key]} rows={key==="rol"?2:3} maxLength={Math.max(max*2,160)} aria-invalid={length>max}
            onChange={event=>update(event.currentTarget.value,key)}/>
          <span>{length} / {max} karakter</span>
        </label>;
      })}
      <button className="astral-pill" type="button" disabled={!changed} onClick={restoreRole}>Bu rolü eski haline getir</button>
    </fieldset>
    <label className="aura-stage-field">Kadro gerekçesi
      <textarea rows={3} maxLength={960} value={rationale}
        onChange={event=>{retire();setRationale(event.currentTarget.value);}}/>
      <span>{Array.from(rationale).length} / 480 karakter</span>
    </label>
    <div className="aura-stage-actions">
      <button className="astral-pill" type="button" disabled={!edits.size&&rationale===selected.rationale}
        onClick={()=>{retire();setEdits(new Map());setRationale(selected.rationale);}}>Bütün metin değişikliklerini geri al</button>
      <button className="astral-pill" type="button" disabled={busy} onClick={()=>void inspect()}>Rol değişikliklerini karşılaştır</button>
      <button className="astral-pill" type="button" onClick={close}>Rol düzenlemeyi kapat</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {review&&<section aria-label="Özgün ve düzenlenen rol farkları">
      <h5 tabIndex={-1} ref={resultHeading}>Özgün ve düzenlenen rol farkları</h5>
      <p>{review.deltas.length} rol alanı değişti. {review.roles.roles.length} rolün tamamı, eski sırayla dosyada.</p>
      <ol className="story-cast-project-actors">
        {review.deltas.map(change=><li key={change.id+":"+change.field}>
          <strong>{change.order}. rol · {ROLE_REVISION_FIELDS[change.field].label}</strong>
          <div>Önce: {change.before}</div><div>Sonra: {change.after}</div>
        </li>)}
      </ol>
      {review.rationaleChanged&&<div><strong>Kadro gerekçesi</strong><p>Önce: {selected.rationale}</p>
        <p>Sonra: {review.roles.rationale}</p></div>}
      <dl className="aura-stage-receipt" style={{overflowWrap:"anywhere"}}>
        <dt>Özgün öneri izi</dt><dd><code>{review.originalSha}</code></dd>
        <dt>Düzenlenen öneri izi</dt><dd><code data-story-role-revision-sha>{review.revisedSha}</code></dd>
      </dl>
      <label><input type="checkbox" checked={accepted} onChange={event=>setAccepted(event.currentTarget.checked)}/> Rol metni farklarını inceledim.</label>
      <div className="aura-stage-actions">
        <button className="astral-pill" type="button" disabled={!accepted}
          onClick={()=>download(review.bytes,ROLE_REVISION_FILE)}>Düzenlenen rol önerisini indir</button>
        <button className="astral-pill" type="button" disabled={!accepted}
          onClick={()=>apply(review.bytes)}>Düzenlenen öneriyi rol listesine aktar</button>
      </div>
    </section>}
  </section>;
}
