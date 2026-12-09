import LocalStoryRoleProposalEditor from "./LocalStoryRoleProposalEditor";
import LocalStoryRoleHandoff from "./LocalStoryRoleHandoff";
import { adoptionHandoff, proposeHandoff } from "../spatial/storyRoleHandoff";
import { useEffect, useRef, useState } from "react";
import LocalStoryRoleSceneEditor from "./LocalStoryRoleSceneEditor";
import {
  PROPOSAL_BYTES, ADOPTED_STORY_BYTES, ROLE_REVIEW_LIMIT, requestedRoleCount, readLocalRoleProposal, prepareRoleReference,
  inspectRoleStory, type ApprovedRoleReference, type RoleSuggestion, type RoleStoryReceipt,
} from "../spatial/storyRoleAdoption";

export default function LocalStoryRoleReview({ sourceHash, sourceText }: { sourceHash: string; sourceText: string }) {
  const [choice, setChoice] = useState<"auto" | "exact">("auto");
  const [wanted, setWanted] = useState("");
  const count = choice === "exact" ? requestedRoleCount(wanted) : undefined;
  const [selected, setSelected] = useState<RoleSuggestion | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const revision = useRef(0);
  const downloadUrl = useRef("");
  const input = useRef<ArrayBuffer | null>(null);
  const [reference, setReference] = useState<ApprovedRoleReference | null>(null);
  const [draft, setDraft] = useState<RoleStoryReceipt | null>(null);
  const [checkMessage, setCheckMessage] = useState("");
  const [checkError, setCheckError] = useState("");
  const [working, setWorking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingRoles,setEditingRoles]=useState(false);
  const proposalEditor=useRef<HTMLButtonElement>(null);
  const selection=useRef<HTMLButtonElement>(null);
  const openEditor = useRef<HTMLButtonElement>(null);

  function dropDownload() {
    if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    downloadUrl.current = "";
  }

  function showFile(bytes: ArrayBuffer, name: string) {
    dropDownload();
    downloadUrl.current = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = downloadUrl.current;
    anchor.download = name;
    anchor.click();
  }

  function resetReference() {
    revision.current++;
    dropDownload();
    setWorking(false);
    setReference(null);
    setDraft(null);
    setEditing(false);
    setCheckMessage("");
    setCheckError("");
  }

  function resetProposal() {
    resetReference();
    input.current = null;
    setError("");
    setSelected(null);
    setNotice("");
    setEditingRoles(false);
  }

  useEffect(() => () => { revision.current++; dropDownload(); }, []);

  async function pick(file: File | undefined) {
    resetProposal();
    const ticket = revision.current;
    if (!file || count === null) return;
    if (!file.size || file.size > PROPOSAL_BYTES) {
      setError("Rol önerisi dosyası boş veya boyut sınırını aşıyor.");
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      const result = readLocalRoleProposal(bytes, sourceHash, count);
      if (ticket !== revision.current) return;
      input.current = bytes;
      setSelected(result);
      setNotice(`${result.roles.length} rol önerisi incelenebilir. Henüz hiçbir rol onaylanmadı.`);
    } catch (reason) {
      if (ticket !== revision.current) return;
      setError(reason instanceof Error ? reason.message : "Rol önerisi bu cihazda okunamadı.");
    }
  }

  function useRevised(bytes:ArrayBuffer) {
    if(count===null)return;
    const revised=readLocalRoleProposal(bytes,sourceHash,count);
    resetProposal();
    input.current=bytes.slice(0);
    setSelected(revised);
    setNotice(`${revised.roles.length} düzenlenen rol yeniden incelenebilir. Henüz hiçbir rol onaylanmadı.`);
    requestAnimationFrame(()=>selection.current?.focus());
  }

  async function approveSelection() {
    if (!input.current || count === null) return;
    const captured = input.current;
    resetReference();
    const ticket = revision.current;
    setWorking(true);
    try {
      const next = await prepareRoleReference(captured, sourceHash, sourceText, count);
      if (ticket !== revision.current) return;
      setReference(next);
      setCheckMessage("Rol dosyası taslak hazırlamak için seçildi. Henüz 3B üretim onayı verilmedi.");
    } catch (reason) {
      if (ticket === revision.current) setCheckError(reason instanceof Error ? reason.message : "Rol izi hazırlanamadı.");
    } finally { if (ticket === revision.current) setWorking(false); }
  }

  async function verifyDraft(file: File | undefined) {
    if (!reference) return;
    const ticket = ++revision.current;
    setWorking(false);
    dropDownload();
    setDraft(null);
    setEditing(false);
    setCheckMessage("");
    setCheckError("");
    if (!file) return;
    if (!file.size || file.size > ADOPTED_STORY_BYTES) {
      setCheckError("Kadro taslağı boş veya inceleme sınırının dışında.");
      return;
    }
    setWorking(true);
    try {
      const checked = await inspectRoleStory(await file.arrayBuffer(), reference);
      if (ticket !== revision.current) return;
      setDraft(checked);
      setCheckMessage(`${checked.characters.length} karakter incelenen rol sırası, görev ve amaçla eşleşti.`);
    } catch (reason) {
      if (ticket === revision.current) setCheckError(reason instanceof Error ? reason.message : "Kadro taslağı okunamadı.");
    } finally { if (ticket === revision.current) setWorking(false); }
  }

  return <section aria-label="Öyküye göre rol önerisi">
    <h4>Öyküye göre kadro</h4>
    <fieldset>
      <legend>Kadro sayısı nasıl belirlensin?</legend>
      <div className="aura-stage-field">
        <label htmlFor="aura-role-review-mode">Kadro sayısı tercihi</label>
        <select id="aura-role-review-mode" value={choice} onChange={event => {
          resetProposal();
          setChoice(event.currentTarget.value === "exact" ? "exact" : "auto");
        }}>
          <option value="auto">AURA öyküye göre önerir</option>
          <option value="exact">Sayıyı ben belirlerim</option>
        </select>
      </div>
      {choice === "exact" && <div className="aura-stage-field">
        <label htmlFor="aura-role-review-count">İstenen tam rol sayısı</label>
        <input id="aura-role-review-count" type="text" inputMode="numeric" maxLength={3} value={wanted}
          aria-describedby="aura-role-review-budget" aria-invalid={Boolean(wanted) && count === null}
          onChange={event => { resetProposal(); setWanted(event.currentTarget.value); }} />
        <span id="aura-role-review-budget">Bir öneri dosyasına 1–{ROLE_REVIEW_LIMIT} rol sığar.
          Bu proje kadrosunun sınırı değil; daha büyük bir kadro ayrı inceleme paketleriyle hazırlanabilir.</span>
      </div>}
      {wanted && count === null && <p role="status">Bu öneri dosyası için 1–{ROLE_REVIEW_LIMIT} arası bir tam sayı gir.</p>}
    </fieldset>
    {count !== null && <p>Yerel öykü yardımcısında başlangıç dosyasını <code>--oyku</code> ile ver.
      <code data-role-plan-flag>{count === undefined ? " --rol-onerisi" : ` --rol-sayisi ${count}`}</code> ve yukarıdaki <code>--kaynak-onayi</code> izini kullan.
      <code> --plan</code> ile yazdırdığın öneri dosyasını burada aç.</p>}
    {count!==null&&<LocalStoryRoleHandoff key={sourceHash+":"+String(count)} plan={proposeHandoff(sourceHash,count)} download={showFile}/>}
    <p>Bu aşama rol önerir; karakter, sahne veya 3B dosyası üretmez.</p>
    <label className="aura-stage-field">Yerel rol önerisi dosyası
      <input type="file" accept=".json,application/json" disabled={count === null} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void pick(file);
      }} />
    </label>
    <p role="status">{notice}</p>
    {error && <p role="alert">{error}</p>}
    {selected && <>
      <p><strong>Kadro gerekçesi:</strong> {selected.rationale}</p>
      <ol aria-label="Bütün önerilen roller" tabIndex={0} className="story-cast-project-actors">
        {selected.roles.map(({ kimlik, rol, amac, gerekce }) => <li key={kimlik}>
          <div><strong>{rol}</strong></div>
          <div>Amaç: {amac}</div>
          <div>Gerekçe: {gerekce}</div>
        </li>)}
      </ol>
      {editingRoles&&input.current? <LocalStoryRoleProposalEditor selected={selected} original={input.current}
        source={sourceHash} requested={count??undefined} download={showFile} apply={useRevised} close={()=>{
          dropDownload();
          setEditingRoles(false);
          requestAnimationFrame(()=>proposalEditor.current?.focus());
        }}/>:<>
        <button className="astral-pill" type="button" ref={proposalEditor} onClick={()=>{
          resetReference();
          setEditingRoles(true);
        }}>Önerilen rolleri düzenle</button>
        <button className="astral-pill" type="button" ref={selection} disabled={working || Boolean(reference)}
          onClick={() => void approveSelection()}>Rolleri kadro taslağı için seç</button>
      </>}
    </>}
    {reference && <fieldset>
      <legend>İncelenen rollerden kadro taslağı</legend>
      <dl className="aura-stage-receipt">
        <dt>Rol dosyası izi (SHA-256)</dt><dd><code>{reference.roleSha}</code></dd>
        <dt>Öykü başlangıcı izi (SHA-256)</dt><dd><code>{reference.sourceSha}</code></dd>
      </dl>
      <p>Yerel öykü yardımcısına <code>--oyku</code> ve <code>--kaynak-onayi</code> yanında
        <code> --rol-plani</code> ile bu rol dosyasını, <code>--rol-plani-onayi</code> ile rol izini ver.</p>
      <button className="astral-pill" type="button" onClick={() => showFile(reference.bytes, "incelenen-roller.json")}>
        İncelenen rol dosyasını indir
      </button>
      <LocalStoryRoleHandoff key={reference.roleSha} plan={adoptionHandoff(reference)} download={showFile}/>
      <button className="astral-pill" type="button" onClick={resetReference}>Rol seçimini kaldır</button>
      <label className="aura-stage-field">Rollerden hazırlanan yerel kadro dosyası
        <input type="file" accept=".json,application/json" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void verifyDraft(file);
        }} />
      </label>
      {draft && <>
        <h5>{draft.title}</h5>
        <p>{draft.premise}</p>
        <p>{draft.locations.length} mekân · {draft.kind === "proje" ? "Ayrı paketlere bölünecek proje taslağı" : "Tek yerel üretim paketi"}</p>
        <dl className="aura-stage-receipt"><dt>Kadro taslağı izi (SHA-256)</dt><dd><code>{draft.sha}</code></dd></dl>
        {editing ? <LocalStoryRoleSceneEditor key={draft.sha} original={draft} reference={reference}
          download={showFile} close={() => {
            dropDownload();
            setEditing(false);
            requestAnimationFrame(() => openEditor.current?.focus());
          }} /> : <>
          <button className="astral-pill" type="button" onClick={() => showFile(draft.bytes, "incelenen-kadro-taslagi.json")}>
            Eşleşen kadro taslağını indir
          </button>
          <button className="astral-pill" type="button" ref={openEditor} onClick={() => {
            dropDownload();
            setEditing(true);
          }}>Kadro ve mekânları düzenle</button>
          <p>Dosyayı indirmek Blender üretimini başlatmaz. Ayrı yerel üretim onayı gerekir.</p>
        </>}
      </>}
    </fieldset>}
    {checkMessage && <p role="status">{checkMessage}</p>}
    {checkError && <p role="alert">{checkError}</p>}
  </section>;
}
