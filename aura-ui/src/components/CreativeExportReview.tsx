import { useEffect, useRef, useState } from "react";
import type { CreativeModelId } from "./creativeScenes";
import { prepareCreativeExport, type CreativeExportFormat } from "./prepareCreativeExport";

const displayNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
type Prepared = Awaited<ReturnType<typeof prepareCreativeExport>>;

export default function CreativeExportReview({ creative, target }: { creative: CreativeModelId; target: string }) {
  const request = useRef(0);
  const [working, setWorking] = useState<CreativeExportFormat | null>(null);
  const [snapshot, setSnapshot] = useState<Prepared | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => () => { request.current++; }, []);

  function clear() {
    request.current++;
    setSnapshot(null);
    setWorking(null);
    setError(false);
  }

  async function prepare(format: CreativeExportFormat) {
    if (working) return;
    const token = ++request.current;
    setSnapshot(null);
    setError(false);
    setWorking(format);
    try {
      const staged = await prepareCreativeExport(creative, target, format);
      if (token === request.current) setSnapshot(staged);
    } catch {
      if (token === request.current) setError(true);
    } finally {
      if (token === request.current) setWorking(null);
    }
  }

  function download() {
    if (!snapshot || working) return;
    const url = URL.createObjectURL(new Blob([snapshot.bytes], { type: snapshot.mime }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = snapshot.name;
    try {
      document.body.append(anchor);
      anchor.click();
    } finally {
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  }

  return <section aria-label="Yerel tasarım dışa aktarma incelemesi" className="space-y-2">
    <div className="astral-engine-parts">
      <button type="button" className="astral-pill" disabled={Boolean(working)}
        onClick={() => void prepare("glb")}>GLB çıktısını incele</button>
      {creative === "lamp-v1" && <button type="button" className="astral-pill" disabled={Boolean(working)}
        onClick={() => void prepare("stl")}>STL çıktısını incele</button>}
    </div>
    {working && <p role="status">{working.toUpperCase()} yerelde hazırlanıyor…</p>}
    {error && <p role="alert">Çıktı hazırlanamadı. Yeniden deneyebilirsin.</p>}
    {snapshot && <>
      <dl>
        <dt>Dosya</dt><dd>{snapshot.name} · {displayNumber.format(snapshot.bytes.byteLength)} bayt</dd>
        <dt>Birleşik model · G × Y × D</dt><dd>
          {[snapshot.extents.width, snapshot.extents.height, snapshot.extents.depth].map(value => displayNumber.format(value)).join(" × ")} model birimi
        </dd>
      </dl>
      {snapshot.name.endsWith(".stl") && <small>STL yalnızca yüzey geometrisi içerir. Renk ve fiziksel birim içermez; baskıya hazır olduğu doğrulanmadı.</small>}
      <button type="button" className="astral-pill" onClick={download}>İncelenen dosyayı indir</button>
    </>}
    {(working || snapshot) && <button type="button" className="astral-pill" onClick={clear}>Çıktıyı temizle</button>}
    <small>Birleşik geometrinin kopyası; ışıklar, inceleme görünümü ve sohbet dahil değil. Ölçüler fiziksel değildir.</small>
  </section>;
}
