import { useEffect, useRef, useState } from "react";
import { inspectLocalPluginManifest, PLUGIN_MANIFEST_LIMIT } from "../plugins/localPluginManifest";

export default function LocalPluginManifest() {
  const [file,setFile] = useState<File|null>(null);
  const [result,setResult] = useState<Awaited<ReturnType<typeof inspectLocalPluginManifest>>|null>(null);
  const [status,setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const allowed = !!file && /\.json$/i.test(file.name) && file.size > 0 && file.size <= PLUGIN_MANIFEST_LIMIT;
  useEffect(() => () => { sequence.current++; }, []);
  function reset(next: File|null) {
    sequence.current++; setFile(next); setResult(null); setStatus("");
  }
  async function review() {
    if (!file || !allowed) return;
    const generation = ++sequence.current;
    setResult(null); setStatus("İnceleniyor.");
    try {
      const next = await inspectLocalPluginManifest(new Uint8Array(await file.arrayBuffer()));
      if (sequence.current === generation) {setResult(next);setStatus("");}
    } catch { if (sequence.current === generation) setStatus("Dosya okunamadı veya biçim geçersiz."); }
  }
  return <section aria-label="Yerel eklenti bildirimi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Yerel eklenti bildirimi</h3>
    <p className="text-sm text-slate-400">Seçilen JSON dosyasındaki beyanı gösterir. İzin vermez, eklentiyi kurmaz veya çalıştırmaz.</p>
    <label className="block text-sm">Bildirim dosyası
      <input ref={input} type="file" accept=".json" className="ml-2" onChange={event=>reset(event.currentTarget.files?.[0]??null)} />
    </label>
    {file && !allowed && <p role="alert">16 KiB veya daha küçük bir JSON dosyası seç.</p>}
    <button className="astral-pill" type="button" disabled={!allowed || status==="İnceleniyor."} onClick={()=>void review()}>Bildirimi incele</button>
    {file && <button className="astral-pill ml-2" type="button" onClick={()=>{if(input.current) input.current.value="";reset(null);}}>Temizle</button>}
    {status && <p role="status">{status}</p>}
    {result && <div className="space-y-2 break-all text-sm">
      <p><bdi>{result.id}</bdi> · {result.version}</p>
      <p>Beyan edilen yetenekler: {result.capabilities.length ? result.capabilities.join(", ") : "Yok"}</p>
      <p>Beyan edilen izinler: {result.permissions.length ? "" : "Yok"}</p>
      <ul className="list-disc pl-5">{result.permissions.map(item=><li key={item.id}>{item.id}: {item.description}</li>)}</ul>
      {result.ignored > 0 && <p>{result.ignored} başka alan yorumlanmadı.</p>}
      <p>Dosya SHA-256: <code>{result.sha256}</code></p>
      <p>Bu parmak izi yayıncı imzasını veya eklentinin güvenli olduğunu doğrulamaz.</p>
    </div>}
  </section>;
}
