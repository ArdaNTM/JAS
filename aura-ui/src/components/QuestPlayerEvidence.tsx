import { Fragment, useEffect, useRef, useState } from "react";
import {
  inspectQuestPlayerModel, QUEST_PLAYER_MANIFEST_LIMIT, readQuestPlayerProof,
  type QuestPlayerInspection, type QuestPlayerProof,
} from "../spatial/questPlayerAsset";

import type { QuestReceipt } from "../spatial/storyQuestRoute";

type Inputs = Readonly<{ actor: string; source: ArrayBuffer; routeReceipt?: QuestReceipt }>;
const message = (error: unknown) => error instanceof Error ? error.message : "Oyuncu dosyası incelenemedi.";

export default function QuestPlayerEvidence(props: Inputs) {
  const [open, setOpen] = useState(false);
  return <section className="story-quest-player-proof" aria-label="Oyuncu dosyası denetimi">
    <h5>Oyuncu dosyası denetimi</h5>
    <p>Önceden üretilmiş yerel pakette oyuncunun ve iki animasyonun eşleşmesini kontrol et.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {open ? "Dosya denetimini kapat" : "Oyuncu dosyasını denetle"}
    </button>
    {open && <PlayerEvidenceFields {...props} />}
  </section>;
}

function PlayerEvidenceFields({ actor, source, routeReceipt }: Inputs) {
  const [proof, setProof] = useState<QuestPlayerProof | null>(null);
  const [observed, setObserved] = useState<QuestPlayerInspection | null>(null);
  const [busy, setBusy] = useState<"manifest" | "glb" | null>(null);
  const [issue, setIssue] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);

  function begin(next: "manifest" | "glb") {
    active.current?.abort();
    const scope = new AbortController();
    active.current = scope;
    setIssue("");
    setObserved(null);
    setBusy(next);
    return scope;
  }
  function finish(scope: AbortController) {
    if (active.current !== scope) return;
    active.current = null;
    setBusy(null);
  }
  async function pickManifest(file: File) {
    const scope = begin("manifest");
    setProof(null);
    try {
      if (file.name.toLocaleLowerCase("en-US") !== "manifest.json" || !file.size || file.size > QUEST_PLAYER_MANIFEST_LIMIT) {
        throw Error("Yerel paketten en fazla 64.000 bayt boyutunda bir manifest.json seç.");
      }
      const bytes = await file.arrayBuffer();
      scope.signal.throwIfAborted();
      const linked = await readQuestPlayerProof(bytes, source, actor, scope.signal, routeReceipt);
      if (active.current === scope) setProof(linked);
    } catch (reason) { if (active.current === scope) setIssue(message(reason)); }
    finally { finish(scope); }
  }
  async function pickModel(file: File) {
    if (!proof) return;
    const scope = begin("glb");
    try {
      const result = await inspectQuestPlayerModel(proof, file, scope.signal);
      if (active.current === scope) setObserved(result);
    } catch (reason) { if (active.current === scope) setIssue(message(reason)); }
    finally { finish(scope); }
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(null);
    setObserved(null);
    setIssue("");
  }

  return <div className="story-quest-player-inspection">
    <p>Dosyalar çalıştırılmaz, ekrana model yüklenmez ve ağ üzerinden gönderilmez. Rota onayı değişmez.</p>
    {routeReceipt && <p>Önce bildirimdeki rota izi ve varsa konuşma ile geçit konumları karşılaştırılır. Bu, Godot projesinin çalıştığını doğrulamaz.</p>}
    <LocalFile title="Oyuncu için paket bildirimi" accept=".json,application/json"
      onFile={file => void pickManifest(file)} />
    {proof && <>
      <p role="status">Bildirim bu öykü ve oyuncuya bağlı: <code>{proof.asset.name}</code>.</p>
      {proof.matchedRoute && <p data-quest="verified-dialogue" role="status">Rehber konuşması ve rota izi bildirime uyuyor: <code>{proof.matchedRoute}</code>.</p>}
      <LocalFile title="Seçili oyuncunun GLB dosyası" accept=".glb,model/gltf-binary"
        onFile={file => void pickModel(file)} />
    </>}
    {busy && <>
      <p role="status">{busy === "manifest" ? "Öykü izi karşılaştırılıyor…" : "GLB, iskelet ve animasyonlar denetleniyor…"}</p>
      <button className="astral-pill" type="button" onClick={cancel}>Denetimi iptal et</button>
    </>}
    {issue && <p role="alert">{issue}</p>}
    {observed && <dl className="aura-stage-receipt" data-quest="verified-model">
      <dt>Yerelde eşleşen oyuncu dosyası</dt><dd>{observed.name}</dd>
      <dt>GLB izi (SHA-256)</dt><dd><code>{observed.modelHash}</code></dd>
      <dt>Bağlı kemikler</dt><dd>{observed.joints}</dd>
      <dt>İskelete bağlı ağ düğümleri</dt><dd>{observed.skinnedNodes}</dd>
      {observed.clips.map(clip => <Fragment key={clip.label}>
        <dt>{clip.label}</dt><dd>{clip.channels} iskelet kanalı</dd>
      </Fragment>)}
    </dl>}
  </div>;
}

function LocalFile({ title, accept, onFile }: { title: string; accept: string; onFile: (value: File) => void }) {
  return <label className="aura-stage-field">{title}
    <input type="file" accept={accept} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) onFile(file);
    }} />
  </label>;
}
