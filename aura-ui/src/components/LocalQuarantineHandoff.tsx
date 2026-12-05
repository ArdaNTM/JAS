import { useState } from "react";
import { quarantineReviewChecklist } from "./quarantineReviewChecklist";
import type { SourceComparison } from "./quarantineReviewStages";

export default function LocalQuarantineHandoff({ expected, comparison, proposedTests }: {
  expected: string;
  comparison: SourceComparison;
  proposedTests: number;
}) {
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState("");
  const content = quarantineReviewChecklist(expected, comparison, proposedTests);
  if (!content) return null;
  function download() {
    if (!preview || !content) return;
    let url: string | null = null;
    let link: HTMLAnchorElement | null = null;
    try {
      url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
      link = document.createElement("a");
      link.href = url;
      link.download = "aura-karantina-inceleme-notu.txt";
      document.body.append(link);
      link.click();
      setNotice("");
    } catch {
      setNotice("Dosya indirilemedi. İnceleme metnini seçip kopyalayabilirsin.");
    } finally {
      link?.remove();
      const allocated = url;
      if (allocated) window.setTimeout(() => URL.revokeObjectURL(allocated), 10_000);
    }
  }
  return <section aria-label="Owner inceleme notu" className="space-y-2">
    <button type="button" className="astral-pill" aria-expanded={preview} onClick={() => {
      setNotice("");
      setPreview(value => !value);
    }}>{preview ? "İnceleme notunu kapat" : "İnceleme notunu önizle"}</button>
    {preview && <>
      <p>Yerel metin kopyası yalnız özeti ve açık inceleme adımlarını içerir. Kaynak baytları ve yerel dosya adı dahil değildir.</p>
      <label className="block">İmzasız inceleme notu
        <textarea readOnly value={content} rows={8} className="block w-full rounded border border-cyan-900 bg-slate-950 p-2" />
      </label>
      <button type="button" className="astral-pill" onClick={download}>Notu .txt olarak indir</button>
      {notice && <p role="status">{notice}</p>}
    </>}
  </section>;
}
