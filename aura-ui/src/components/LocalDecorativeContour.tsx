import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_CONTOUR_BYTES, makeLocalDecorativeContour } from "./decorativeContourModel";
import { projectLocalPart, readLocalGlbModel, type LocalGlbPart } from "../spatial/localGlbPreview";

export default function LocalDecorativeContour() {
  const revision = useRef(0);
  const [picked, setPicked] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ bytes: ArrayBuffer; part: LocalGlbPart; mime: string } | null>(null);
  const [yaw, setYaw] = useState(30);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { revision.current++; }, []);
  const path = useMemo(() => preview ? projectLocalPart(preview.part, yaw, 20) : "", [preview, yaw]);

  function select(file: File | null) {
    revision.current++;
    setPicked(file); setPreview(null); setWorking(false); setError(""); setYaw(30);
  }
  async function load() {
    if (!picked || working) return;
    if (!/\.json$/i.test(picked.name) || !picked.size || picked.size > MAX_CONTOUR_BYTES) {
      setError("En fazla 4 KiB boyutunda dolu bir JSON dosyası seç.");
      return;
    }
    const token = ++revision.current;
    setWorking(true); setError("");
    try {
      const source = new Uint8Array(await picked.arrayBuffer());
      if (token !== revision.current) return;
      const { GLB_MEDIA_TYPE, exportCreativeGlb } = await import("./creativeGlb");
      if (token !== revision.current) return;
      const bytes = await exportCreativeGlb(makeLocalDecorativeContour(source));
      if (token !== revision.current) return;
      const { assembly } = readLocalGlbModel(bytes);
      if (!assembly) throw new Error("Dekoratif GLB önizlemesi açılamadı.");
      setPreview({ bytes, part: assembly, mime: GLB_MEDIA_TYPE });
    } catch (reason) {
      if (token === revision.current) setError(reason instanceof Error ? reason.message : "Kontur okunamadı.");
    } finally {
      if (token === revision.current) setWorking(false);
    }
  }
  function download() {
    if (!preview) return;
    const url = URL.createObjectURL(new Blob([preview.bytes], { type: preview.mime }));
    try {
      const link = document.createElement("a");
      link.href = url; link.download = "aura-dekoratif-kontur.glb";
      link.click();
    } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  return <details onToggle={event => { if (!event.currentTarget.open) select(null); }}>
    <summary>Yerel JSON konturundan dekoratif rölyef</summary>
    <p>Noktalar sırayla girilir; son nokta ilk noktayı tekrar etmez. Yalnız bu dosya okunur.
      Model fiziksel ölçek taşımaz ve üretime hazır değildir.</p>
    <pre className="whitespace-pre-wrap">{'{"points":[[0,0],[100,0],[80,60],[0,65]]}'}</pre>
    <label className="block">Kontur dosyası seç <input type="file" accept=".json" onChange={event => {
      const chosen = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (chosen) select(chosen);
    }} /></label>
    {picked && <button className="astral-pill" type="button" disabled={working} onClick={() => void load()}>
      {working ? "Yerelde hazırlanıyor…" : "Konturu yerelde aç"}
    </button>}
    {error && <p role="alert">{error}</p>}
    {preview && <>
      <svg viewBox="0 0 320 200" role="img" aria-label="Dekoratif konturun döndürülebilir 3B tel kafes görünümü"
        className="w-full rounded bg-slate-950 text-cyan-300">
        <path d={path} fill="none" stroke="currentColor" strokeWidth="0.65" />
      </svg>
      <label className="block">Yatay döndürme: {yaw}°
        <input type="range" min={-180} max={180} value={yaw} onChange={event => setYaw(Number(event.currentTarget.value))} />
      </label>
      <button className="astral-pill" type="button" onClick={download}>Rölyefi GLB olarak indir</button>
    </>}
    {picked && <button className="astral-pill" type="button" onClick={() => select(null)}>Konturu temizle</button>}
  </details>;
}
