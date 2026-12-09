import LocalStoryProjectDelivery from "./LocalStoryProjectDelivery";
import { useEffect, useRef, useState } from "react";
import {
  inspectProjectManifest, projectExportSelection, type CheckedProjectManifest, type CheckedStoryProject,
} from "../spatial/storyProjectPackages";

export default function LocalStoryProjectExport({ proof }: { proof: CheckedStoryProject }) {
  const [picked, setPicked] = useState(new Map<number, CheckedProjectManifest>());
  const [selected, setSelected] = useState(0);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const version = useRef(0);
  const batch = proof.batches[selected];
  const manifest = picked.get(batch.number);
  let flags: string[] | null = null;
  let budget = "";
  try { flags = projectExportSelection(proof, picked); }
  catch (reason) { budget = reason instanceof Error ? reason.message : "Birleşik paket bütçesi hesaplanamadı."; }
  useEffect(() => () => { version.current++; }, []);

  function forget(ordinal: number) {
    setPicked(old => {
      const next = new Map(old);
      next.delete(ordinal);
      return next;
    });
    setReviewed(false);
  }

  async function pick(file: File | undefined) {
    const ticket = ++version.current;
    const captured = batch;
    setError("");
    setNotice("");
    setChecking(false);
    forget(captured.number);
    if (!file) return;
    setChecking(true);
    try {
      const item = await inspectProjectManifest(file, captured);
      if (ticket !== version.current) return;
      setPicked(old => new Map(old).set(captured.number,item));
      setNotice(`${captured.number}. paket: üretim bildirimi önizlemeyle eşleşiyor.`);
    } catch (reason) {
      if (ticket !== version.current) return;
      setError(reason instanceof Error ? reason.message : "Üretim bildirimi okunamadı.");
    } finally { if (ticket === version.current) setChecking(false); }
  }

  return <section aria-label="Tek Godot projesi için üretim bildirimi">
    <h4>Tek Godot inceleme projesi</h4>
    <p>Her paketi ayrı üretip bildirimini seç. AURA karakterleri tek Godot projesinde buluşturur; ayrı mekân dilimlerini, kurguları veya rotaları tek dünyaya dönüştürmez.</p>
    <label className="aura-stage-field">Godot için üretim paketi
      <select aria-label="Godot için üretim paketi" value={selected}
        onChange={event => {
          version.current++;
          setSelected(Number(event.currentTarget.value));
          setChecking(false);
          setError("");
          setNotice("");
        }}>
        {proof.batches.map((item, i) => <option key={item.name} value={i}>
          {item.number}. paket {picked.has(item.number) ? "· bildirim seçildi" : ""}
        </option>)}
      </select>
    </label>
    <label className="aura-stage-field">Seçilen paketin üretim bildirimi
      <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void pick(file);
      }} />
    </label>
    {manifest && <button className="astral-pill" type="button" onClick={() => {
      version.current++;
      forget(batch.number);
      setNotice("");
      setError("");
    }}>Bu bildirimi kaldır</button>}
    {checking ? <p role="status">Üretim bildirimi denetleniyor…</p> : (notice && <p role="status">{notice}</p>)}
    {(error || budget) && <p role="alert">{error || budget}</p>}
    <p>{picked.size} / {proof.batches.length} üretim bildirimi eşleşiyor.</p>
    <p>Bu aşama yalnız dosya izlerini hazırlar. Godot aktarıcı, üretim klasörlerindeki bütün GLB dosyalarını ayrıca denetler.</p>
    <button className="astral-pill" type="button" disabled={!flags || checking}
      onClick={() => setReviewed(true)}>Godot aktarım girdilerini göster</button>
    {reviewed && flags && <div>
      <dl className="aura-stage-receipt">
        <dt>Proje kaynak izi</dt><dd><code>{proof.sourceSha}</code></dd>
        <dt>Kadro dizini izi</dt><dd><code>{proof.indexSha}</code></dd>
      </dl>
      <p>Yerel <code>story_project_godot.py</code> yardımcısında proje kaynağını
        <code> --plan</code>, kaynak izini <code>--onay</code>, inceleme klasörünü <code>--dizin</code> ve yeni hedefi <code>--cikti</code> ile ver.</p>
      <ol aria-label="Godot’a verilecek üretim izleri">
        {flags.map((flag, i) => <li key={flag}>Paket {proof.batches[i].number}: <code>--paket {flag}=KLASÖR</code></li>)}
      </ol>
      <p>KLASÖR yerine ilgili yerel üretim klasörünü seç. Bu arayüz tek başına işlem başlatmaz veya yetki vermez.</p>
      <LocalStoryProjectDelivery proof={proof} manifests={picked} />
    </div>}
  </section>;
}
