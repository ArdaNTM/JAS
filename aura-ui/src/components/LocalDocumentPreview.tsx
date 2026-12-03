import { useEffect, useRef, useState } from "react";
import {
  findLocalLines, MAX_LOCAL_TEXT_BYTES, previewLocalText, supportsLocalText, type LocalSearchMode, type LocalTextPreview,
} from "../documents/localTextPreview";

export default function LocalDocumentPreview() {
  const generation = useRef(0);
  const [picked, setPicked] = useState<File | null>(null);
  const [preview, setPreview] = useState<LocalTextPreview | null>(null);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<LocalSearchMode>("phrase");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  useEffect(() => () => { generation.current++; }, []);

  function reset(file: File | null = null) {
    generation.current++;
    setPicked(file);
    setPreview(null);
    setQuery("");
    setMode("phrase");
    setError("");
    setWorking(false);
  }

  async function showPicked() {
    if (!picked || working) return;
    if (!supportsLocalText(picked.name)) { setError("TXT, Markdown, CSV veya TSV seç."); return; }
    if (!picked.size || picked.size > MAX_LOCAL_TEXT_BYTES) {
      setError("En fazla 256 KB boyutunda dolu bir dosya seç.");
      return;
    }
    const token = ++generation.current;
    setWorking(true);
    setError("");
    try {
      const result = previewLocalText(picked.name, new Uint8Array(await picked.arrayBuffer()));
      if (token === generation.current) {
        setPreview(result);
        setPicked(null);
      }
    } catch (reason) {
      if (token === generation.current) setError(reason instanceof Error ? reason.message : "Dosya okunamadı.");
    } finally {
      if (token === generation.current) setWorking(false);
    }
  }

  const lines = preview ? findLocalLines(preview, query, mode) : [];
  return <section aria-label="Yerel belge önizleme" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Yerel belge önizleme</h3>
    <p className="text-sm text-slate-400">Tek bir UTF-8 metin dosyasını satır numaralarıyla önizle. İçerik sunucuya, modele veya hafızaya gönderilmez.</p>
    <label className="block text-sm">
      Dosya seç (TXT, Markdown, CSV veya TSV; en fazla 256 KB)
      <input type="file" accept=".txt,.md,.markdown,.csv,.tsv" className="mt-2 block max-w-full"
        onChange={event => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) reset(selected);
        }} />
    </label>
    {picked && <button type="button" className="astral-pill" disabled={working}
      onClick={() => void showPicked()}>{working ? "Yerelde okunuyor…" : "Seçtiğim dosyayı yerelde aç"}</button>}
    {(picked || preview) && <button type="button" className="astral-pill" onClick={() => reset()}>
      Belgeyi kapat ve temizle
    </button>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {preview && <div className="space-y-3">
      <h4 className="break-all text-cyan-200">{preview.name}</h4>
      <label className="block text-sm">
        Önizlemede ara
        <input type="search" value={query} maxLength={100}
          className="mt-2 block w-full rounded border border-cyan-900 p-2"
          onChange={event => setQuery(event.currentTarget.value)} />
      </label>
      <label className="block text-sm">
        Arama biçimi
        <select value={mode} className="ml-2 rounded border border-cyan-900 p-1"
          onChange={event => setMode(event.currentTarget.value === "allWords" ? "allWords" : "phrase")}>
          <option value="phrase">Tam ifade</option>
          <option value="allWords">Tüm sözcükler aynı satırda</option>
        </select>
      </label>
      <p role="status" className="text-xs text-slate-400">
        {lines.length ? `${lines.length} satır gösteriliyor (en fazla 40).` : "Eşleşme bulunamadı."}
        {preview.lineLimitReached && " Arama ilk 1200 satırla sınırlı."}
        {" "}Uzun satırlarda en fazla 700 karakter gösterilir. Arama satırın tamamını tarar.
      </p>
      <ol aria-label="Belge kaynak satırları" className="space-y-1">
        {lines.map(line => (
          <li key={line.number} className="grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-2 rounded border border-cyan-950 p-2">
            <span className="text-xs text-cyan-300" aria-label={`Satır ${line.number}`}>{line.number}</span>
            <pre className="whitespace-pre-wrap break-words text-xs text-slate-200">{line.startsMidLine ? "… " : ""}{line.text}{line.shortened ? " …" : ""}</pre>
          </li>
        ))}
      </ol>
    </div>}
  </section>;
}
