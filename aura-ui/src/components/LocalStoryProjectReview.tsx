import LocalStoryProjectExport from "./LocalStoryProjectExport";
import { useEffect, useRef, useState } from "react";
import { inspectStoryProjectFiles, reopenVerifiedBatch, type CheckedStoryProject } from "../spatial/storyProjectPackages";

export default function LocalStoryProjectReview() {
  const [source, setSource] = useState<File | null>(null);
  const [index, setIndex] = useState<File | null>(null);
  const [files, setFiles] = useState<readonly File[]>([]);
  const [proof, setProof] = useState<CheckedStoryProject | null>(null);
  const [active, setActive] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const transient = useRef("");
  const selected = proof?.batches[active];

  function clearLink() {
    if (transient.current) URL.revokeObjectURL(transient.current);
    transient.current = "";
  }
  function invalidate() {
    generation.current++;
    clearLink();
    setProof(null);
    setActive(0);
    setBusy(false);
    setError("");
    setNotice("");
  }
  useEffect(() => () => { generation.current++; clearLink(); }, []);

  async function review() {
    if (!source || !index || !files.length) return;
    invalidate();
    const ticket = generation.current;
    setBusy(true);
    setNotice("Proje kaynağı, mekânlar ve tüm paketler eşleştiriliyor…");
    try {
      const result = await inspectStoryProjectFiles(source, index, files);
      if (ticket !== generation.current) return;
      setProof(result);
      setNotice(`${result.people} karakter, ${result.rooms} mekân, ${result.batches.length} ayrı inceleme paketi doğrulandı.`);
    } catch (reason) {
      if (ticket !== generation.current) return;
      setError(reason instanceof Error ? reason.message : "Yerel proje dosyaları okunamadı.");
      setNotice("");
    } finally { if (ticket === generation.current) setBusy(false); }
  }

  async function download() {
    if (!selected) return;
    const ticket = ++generation.current;
    clearLink();
    try {
      const payload = await reopenVerifiedBatch(selected);
      if (ticket !== generation.current) return;
      transient.current = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = transient.current;
      anchor.download = selected.name;
      anchor.click();
    } catch (reason) {
      if (ticket !== generation.current) return;
      invalidate();
      setError(reason instanceof Error ? reason.message : "İncelenen paket yeniden okunamadı.");
    }
  }

  return <section className="story-cast-studio" aria-label="Çok paketli proje kadrosu">
    <h4>Birden çok pakete ayrılmış proje</h4>
    <p>Yerel planlayıcının hazırladığı kaynak, dizin ve paketleri birlikte incele. Dosyalar cihazından çıkmaz; Blender veya Godot açılmaz.</p>
    <label className="aura-stage-field">Projenin onaylı kaynak dosyası
      <input type="file" accept=".json,application/json" onChange={event => {
        invalidate();
        setSource(event.currentTarget.files?.[0] ?? null);
      }} />
    </label>
    <label className="aura-stage-field">Projenin kadro dizini
      <input type="file" accept=".json,application/json" onChange={event => {
        invalidate();
        setIndex(event.currentTarget.files?.[0] ?? null);
      }} />
    </label>
    <label className="aura-stage-field">Projenin bütün inceleme paketleri
      <input type="file" accept=".json,application/json" multiple onChange={event => {
        invalidate();
        setFiles(Array.from(event.currentTarget.files ?? []));
      }} />
    </label>
    <button className="astral-pill" type="button" disabled={busy || !source || !index || !files.length}
      onClick={() => void review()}>Proje paketlerini doğrula</button>
    <p role="status">{notice}</p>
    {error && <p role="alert">{error}</p>}
    {proof && selected && <>
      <dl className="aura-stage-receipt">
        <dt>Proje kaynak izi (SHA-256)</dt><dd><code>{proof.sourceSha}</code></dd>
        <dt>Kadro dizini izi (SHA-256)</dt><dd><code>{proof.indexSha}</code></dd>
      </dl>
      {proof.repeats > 0 && <p>{proof.repeats} ortak mekânın tanımı paketler arasında aynı. Oynanabilir sahneler burada birleştirilmedi.</p>}
      <label className="aura-stage-field">İncelenen paket
        <select aria-label="İncelenen paket" value={active} onChange={event => {
          generation.current++;
          clearLink();
          setActive(Number(event.currentTarget.value));
        }}>
          {proof.batches.map((pkg, i) => <option key={pkg.name} value={i}>
            {pkg.number}. paket · {pkg.story.characters.length} karakter
          </option>)}
        </select>
      </label>
      <ul tabIndex={0} aria-label="Seçilen paketin karakterleri" className="story-cast-project-actors">
        {selected.story.characters.map(actor => <li key={actor.id}>
          <strong>{actor.name}</strong> · {actor.role}<br /><span>{actor.goal}</span>
        </li>)}
      </ul>
      <dl className="aura-stage-receipt"><dt>Seçilen paketin izi (SHA-256)</dt><dd><code>{selected.sha}</code></dd></dl>
      <p>Her paket Blender’da ayrıca onaylanır. Doğrulamak veya indirmek üretim onayı değildir.</p>
      <button className="astral-pill" type="button" onClick={() => void download()}>İncelenen proje paketini indir</button>
      <LocalStoryProjectExport proof={proof} />
    </>}
  </section>;
}
