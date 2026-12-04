import { useEffect, useRef, useState } from "react";
import { runLocalResearchDemo, type DemoSource, type ResearchHit } from "../research/localParallelResearch";

const names = {workshop:"Atölye notu (örnek)",review:"İnceleme notu (örnek)"};
function inWorker(source: DemoSource, query: string, signal: AbortSignal): Promise<ResearchHit[]> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("../research/localResearch.worker.ts", import.meta.url), {type: "module"});
    let done = false;
    function cleanup() {
      if (done) return false;
      done = true;
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      return true;
    }
    function cancel() { if (cleanup()) reject(signal.reason); }
    function fail() { if (cleanup()) reject(new Error("Yerel örnek tamamlanamadı.")); }
    signal.addEventListener("abort", cancel, {once:true});
    worker.onmessage = event => {
      if (!Array.isArray(event.data?.hits)) { fail(); return; }
      if (cleanup()) resolve(event.data.hits);
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    try { worker.postMessage({ source, query }); } catch { fail(); }
  });
}
export default function LocalParallelResearch() {
  const [query, setQuery] = useState("ses");
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<ResearchHit[] | null>(null);
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { const old = active.current; active.current = null; old?.abort(); }, []);
  function clear() {
    const old = active.current;
    active.current = null;
    old?.abort();
    setBusy(false); setHits(null); setStatus("");
  }
  async function search() {
    clear();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const result = await runLocalResearchDemo(query, controller.signal, inWorker);
      if (active.current === controller) setHits(result);
    } catch (reason) {
      if (active.current === controller) setStatus(reason instanceof Error ? reason.message : "Arama tamamlanamadı.");
    } finally {
      if (active.current === controller) {
        active.current = null; controller.abort(); setBusy(false);
      }
    }
  }
  return <section aria-label="Paralel yerel arama örneği" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Paralel yerel arama örneği</h3>
    <p className="text-sm text-slate-400">İki kurgusal not ayrı işlemlerde taranır. İnternet, gerçek belgeler ve modeller kullanılmaz.</p>
    <label className="block text-sm">Aranacak sözcük
      <input className="ml-2" value={query} maxLength={64} onChange={event => {
        setQuery(event.currentTarget.value); clear();
      }} />
    </label>
    <button className="astral-pill" type="button" disabled={busy || !query.trim()}
      onClick={() => void search()}>İki örnek notu ara</button>
    {busy && <button className="astral-pill ml-2" type="button" onClick={() => {clear(); setStatus("İki arama iptal edildi.");}}>İptal et</button>}
    {status && <p role="status">{status}</p>}
    {hits && <div>
      <p role="status">{hits.length} eşleşme bulundu.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">{hits.map(hit =>
        <li key={hit.source + ":" + hit.line}>{names[hit.source]} · satır {hit.line}: {hit.text}</li>)}</ul>
    </div>}
  </section>;
}
