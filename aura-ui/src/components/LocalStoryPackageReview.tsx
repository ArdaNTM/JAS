import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import {
  inspectLargeStorySource, inspectStoryAssets, readStoryPackage, STORY_MANIFEST_LIMIT, STORY_PICK_LIMIT,
  type StoryAsset, type StoryAssetReview, type StoryAssetState, type StoryPackage,
} from "../spatial/localStoryPackage";

const resultText: Record<StoryAssetState["kind"], string> = {
  verified: "Eşleşti",
  missing: "Seçilmedi",
  ambiguous: "Aynı adda birden çok dosya",
  size: "Dosya boyutu farklı",
  format: "Dosya biçimi geçersiz",
  digest: "Dosya özeti farklı",
  binding: "Öykü bağlantısı GLB içinde uyuşmuyor",
  unreadable: "Dosya okunamadı",
};
const fileSize = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
function readableSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${fileSize.format(bytes / 1024)} KiB` : `${fileSize.format(bytes / (1024 * 1024))} MiB`;
}

export default function LocalStoryPackageReview({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const scope = useRef<AbortController | null>(null);
  const [active, setActive] = useState(false);
  const [manifest, setManifest] = useState<StoryPackage | null>(null);
  const [picked, setPicked] = useState<File[]>([]);
  const [review, setReview] = useState<StoryAssetReview[]>([]);
  const [working, setWorking] = useState(false);
  const [reportReady, setReportReady] = useState(false);
  const [error, setError] = useState("");
  const [place, setPlace] = useState("");

  function forget() {
    scope.current?.abort();
    scope.current = null;
    setManifest(null);
    setPicked([]);
    setReview([]);
    setWorking(false);
    setReportReady(false);
    setError("");
    setPlace("");
  }

  useEffect(() => {
    if (!visible || blocked) { forget(); setActive(false); }
    return () => { scope.current?.abort(); scope.current = null; };
  }, [visible, blocked]);

  async function loadManifest(file: File) {
    forget();
    if (!visible || blocked || !active) return;
    if (file.name.toLowerCase() !== "manifest.json" || file.size > STORY_MANIFEST_LIMIT) {
      setError("En fazla 64.000 bayt boyutunda bir manifest.json seç.");
      return;
    }
    const controller = new AbortController();
    scope.current = controller;
    setWorking(true);
    try {
      const bytes = await file.arrayBuffer();
      controller.signal.throwIfAborted();
      setManifest(readStoryPackage(bytes));
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Bildirim okunamadı.");
    } finally { if (scope.current === controller) { scope.current = null; setWorking(false); } }
  }

  async function verify() {
    if (!active || !visible || blocked || !manifest || !picked.length || working) return;
    const controller = new AbortController();
    scope.current?.abort();
    scope.current = controller;
    setReview([]);
    setWorking(true);
    setReportReady(false);
    setError("");
    try {
      const results = await inspectStoryAssets(manifest, picked, controller.signal, result => {
        if (scope.current === controller) setReview(rows => [...rows, result]);
      });
      if (scope.current === controller) {
        setReview(results);
        setReportReady(true);
      }
    } catch (reason) {
      if (scope.current === controller) setError(reason instanceof Error ? reason.message : "Dosyalar doğrulanamadı.");
    } finally { if (scope.current === controller) { scope.current = null; setWorking(false); } }
  }

  function cancel() {
    scope.current?.abort();
    scope.current = null;
    setWorking(false);
    setReview([]);
    setReportReady(false);
  }

  function downloadReport() {
    if (!active || !visible || blocked || !manifest || !reportReady || working) return;
    const payload = {
      "biçim": "aura-yerel-öykü-doğrulaması-v1",
      "öykü_taslağının_bildirilen_özeti": manifest.briefHash,
      "doğrulanan": review.filter(r => r.state.kind === "verified").length,
      "beklenen": manifest.assets.length,
      "dosyalar": review.map(r => ({ "dosya": r.asset.name, "sonuç": resultText[r.state.kind] })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.download = "aura-oyku-dosya-dogrulamasi.json";
      link.href = url;
      link.click();
    } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1_000); }
  }

  const verified = review.filter(r => r.state.kind === "verified").length;
  function showFiles(files: readonly StoryAsset[]) {
    return <ul className="space-y-1 text-xs text-slate-400">
      {files.map(file => {
        const observed = review.find(r => r.asset.name === file.name);
        return <li key={file.name} className="break-all">
          <code>{file.name}</code> · {readableSize(file.bytes)}
          {observed && <span className={observed.state.kind === "verified" ? "text-emerald-300" : "text-amber-300"}> · {resultText[observed.state.kind]}</span>}
        </li>;
      })}
    </ul>;
  }

  return <section aria-label="Öykü paketi incelemesi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Öykü paketi incelemesi</h3>
    <p className="text-sm text-slate-400">Öykünün karakterlerini ve mekânlarını listele, istersen yerel Blender ve GLB dosyalarını bildirimle karşılaştır.</p>
    {!active ? <button type="button" className="astral-pill" disabled={!visible || blocked} onClick={() => setActive(true)}>Öykü paketi incelemesini aç</button> : <>
      <button type="button" className="astral-pill" onClick={() => { forget(); setActive(false); }}>Öykü paketi incelemesini kapat</button>
      <label className="block text-sm">Öykü paketi bildirimi
        <input type="file" accept=".json,application/json" className="mt-2 block max-w-full" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void loadManifest(file);
        }} />
      </label>
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      {manifest && <>
        <h4 className="text-cyan-100">{manifest.title}</h4>
        <p className="text-sm text-slate-300">{manifest.premise}</p>
        <p className="text-sm text-slate-400">{manifest.characters.length} karakter · {manifest.locations.length} mekân · {manifest.assets.length} dosya</p>
        <p className="text-xs text-slate-400">Bu kontrol, dosya özetlerini ve GLB içindeki öykü bağlantılarını karşılaştırır. Dosyaları çalıştırmaz veya kimin ürettiğini doğrulamaz.</p>
        {manifest.profile && <LargeStorySourceReview key={manifest.briefHash} manifest={manifest} />}
        <label className="block text-sm">Karşılaştırılacak GLB ve Blender dosyaları
          <input type="file" multiple accept=".glb,.blend" disabled={working} className="mt-2 block max-w-full" onChange={event => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            setPicked(files.length <= STORY_PICK_LIMIT ? files : []);
            setReview([]);
            setReportReady(false);
            setError(files.length <= STORY_PICK_LIMIT ? "" : `Bir incelemede en fazla ${STORY_PICK_LIMIT} dosya seç.`);
          }} />
        </label>
        <button type="button" className="astral-pill" disabled={!picked.length || working} onClick={() => void verify()}>Seçili dosyaları yerelde doğrula</button>
        {working && <button type="button" className="astral-pill ml-2" onClick={cancel}>Doğrulamayı iptal et</button>}
        {working && <p role="status">{review.length} / {manifest.assets.length} dosya incelendi.</p>}
        {reportReady && <p role="status">{verified} / {manifest.assets.length} dosya bildirimle eşleşti.</p>}
        {reportReady && <button type="button" className="astral-pill" onClick={downloadReport}>Doğrulama özetini indir</button>}
        <label className="block text-sm">Karakterleri mekâna göre süz
          <select className="ml-2 max-w-full" value={place} onChange={e => setPlace(e.currentTarget.value)}>
            <option value="">Tüm mekânlar</option>
            {manifest.locations.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <details open>
          <summary className="text-sm text-cyan-100">Karakterler</summary>
          {manifest.characters.filter(c => !place || c.location === place).map(c => <article key={c.id} className="my-2 rounded border border-slate-800 p-2">
            <h5 className="text-sm text-cyan-100">{c.name} · {c.role}</h5>
            <p className="text-sm text-slate-300">{c.goal}</p>
            {showFiles(c.files)}
          </article>)}
        </details>
        <details>
          <summary className="text-sm text-cyan-100">Mekânlar</summary>
          {manifest.locations.map(l => <article key={l.id} className="my-2 rounded border border-slate-800 p-2">
            <h5 className="text-sm text-cyan-100">{l.label}</h5>
            <p className="text-sm text-slate-300">{l.description}</p>
            <p className="text-xs text-slate-400">{l.cast.map(id => manifest.characters.find(c => c.id === id)?.name).join(", ")}</p>
            {showFiles(l.files)}
          </article>)}
        </details>
      </>}
    </>}
  </section>;
}


function LargeStorySourceReview({ manifest }: { manifest: StoryPackage }) {
  const request = useRef<AbortController | null>(null);
  const [checked, setChecked] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  async function pick(file: File) {
    request.current?.abort();
    const scope = new AbortController();
    request.current = scope;
    setBusy(true);
    setChecked("");
    setNote("");
    try {
      const result = await inspectLargeStorySource(manifest, file, scope.signal);
      if (request.current === scope) setChecked(result);
    } catch (reason) {
      if (request.current === scope) setNote(reason instanceof Error ? reason.message : "Paket kaynağı okunamadı.");
    } finally { if (request.current === scope) { request.current = null; setBusy(false); } }
  }
  function stop() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setChecked("");
    setNote("");
  }
  return <section aria-label="Geniş kadronun yerel kaynağı" className="space-y-2 rounded border border-cyan-900 p-3">
    <p className="text-xs text-slate-400">Kaynak dosyası ayrı kontrol edilir. Bu kontrol üretim onayı vermez.</p>
    <label className="block text-sm">Geniş kadronun onaylı kaynak dosyası
      <input type="file" accept=".json,application/json" className="mt-2 block max-w-full" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void pick(file);
      }} />
    </label>
    {busy && <>
      <p role="status">Yerel kaynak izi karşılaştırılıyor…</p>
      <button className="astral-pill" type="button" onClick={stop}>Kaynak denetimini iptal et</button>
    </>}
    {note && <p role="alert">{note}</p>}
    {checked && <p role="status">Kadro sırası ve mekânlar onaylı kaynakla eşleşti. <code>{checked}</code></p>}
  </section>;
}
