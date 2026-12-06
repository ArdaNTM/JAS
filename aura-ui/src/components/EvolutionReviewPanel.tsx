import { useCallback, useEffect, useRef, useState } from "react";
import OfflineImageExamplePanel from "./OfflineImageExamplePanel";
import MemoryReflectionPanel from "./MemoryReflectionPanel";
import ActivationReadinessPanel from "./ActivationReadinessPanel";
import EvolutionSourceEvidence from "./EvolutionSourceEvidence";
import EvolutionReviewComparison from "./EvolutionReviewComparison";
import EvolutionEvidenceLookup from "./EvolutionEvidenceLookup";
import type { ReadyReview } from "./evolutionReviewDelta";
import { quarantineEvidence } from "./quarantineEvidence";
import {
  getDiscoveryProposals, getVerifiedEvolutionPackages,
  getContinuousEvolutionStatus, setContinuousEvolution,
  type DiscoveryProposal, type StaticEvolutionPackage,
} from "../api/client";

import { fetchEvolutionSnapshot, REVIEW_ACCESS, type ReviewSnapshot } from "./evolutionReviewSnapshot";
import { createEvolutionStatusMonitor, type MonitorState } from "./evolutionStatusMonitor";

/**
 * AURA HUD has NO approval authority. The OS-owner WebAuthn review surface
 * lives on another origin in an independently started owner control plane.
 */
export default function EvolutionReviewPanel() {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<ReviewSnapshot | null>(null);
  const reviewRequest = useRef<AbortController | null>(null);
  const discoveryGeneration = useRef(0);
  const tree = snapshot?.kind === "ready" ? snapshot : null;
  const [comparisonBaseline, setComparisonBaseline] = useState<ReadyReview | null>(null);
  const drafts = tree?.drafts ?? [];
  const [message, setMessage] = useState("Gelişim incelemesi yalnızca görüntüleme modundadır.");
  const [exportNotice, setExportNotice] = useState("");
  const [discovered, setDiscovered] = useState<DiscoveryProposal[]>([]);
  const [continuousState, setContinuousState] = useState<MonitorState>({ kind: "checking" });
  const continuous = continuousState.kind === "ready" ? continuousState.status : null;
  const monitor = useRef<ReturnType<typeof createEvolutionStatusMonitor> | null>(null);
  const [discoveryCount, setDiscoveryCount] = useState<number | null>(null);
  const [staticReady, setStaticReady] = useState<StaticEvolutionPackage[]>([]);
  const refreshDiscovered = useCallback(async () => {
    const generation = ++discoveryGeneration.current;
    try {
      const [result, ready] = await Promise.all([getDiscoveryProposals(), getVerifiedEvolutionPackages()]);
      if (generation !== discoveryGeneration.current) return;
      if (result.mode !== "review_only" || result.activation_performed !== false
          || ready.activation_performed !== false || !Number.isSafeInteger(result.proposal_count)
          || result.proposal_count < 0 || !Array.isArray(result.items)
          || !Array.isArray(ready.items) || ready.items.some(item =>
            !item || item.activation_performed !== false || item.sandbox_attested !== false
            || item.status !== "READY_FOR_OWNER_REVIEW")) throw new Error();
      setDiscovered(result.items);
      setDiscoveryCount(result.proposal_count);
      setStaticReady(ready.items);
    } catch {
      if (generation !== discoveryGeneration.current) return;
      // Do not keep previously ready evidence when the current snapshot fails.
      setDiscovered([]);
      setDiscoveryCount(null);
      setStaticReady([]);
    }
  }, []);
  useEffect(() => {
    void refreshDiscovered();
    const status = createEvolutionStatusMonitor(getContinuousEvolutionStatus, setContinuousEvolution, setContinuousState);
    monitor.current = status;
    void status.refresh();
    const discoveryTimer = window.setInterval(() => void refreshDiscovered(), 15000);
    const statusTimer = window.setInterval(() => void status.refresh(), 5000);
    return () => {
      window.clearInterval(discoveryTimer);
      window.clearInterval(statusTimer);
      status.close();
      if (monitor.current === status) monitor.current = null;
      discoveryGeneration.current++;
      reviewRequest.current?.abort();
    };
  }, [refreshDiscovered]);

  const refresh = useCallback(async () => {
    reviewRequest.current?.abort();
    const controller = new AbortController();
    reviewRequest.current = controller;
    setLoading(true);
    setSnapshot(null);
    setExportNotice("");
    const result = await fetchEvolutionSnapshot(controller.signal);
    if (controller.signal.aborted || reviewRequest.current !== controller) return;
    if (result.kind !== "ready" && result.message === REVIEW_ACCESS) setComparisonBaseline(null);
    setSnapshot(result);
    setMessage(result.kind === "ready" ? "Kaynak kanıtlı hedefler; yetkilendirme verilmedi." : result.message);
    setLoading(false);
  }, []);

  const evidence = quarantineEvidence(drafts);
  function downloadEvidence() {
    if (loading || !evidence.drafts.length) return;
    try {
      const file = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(file);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "aura-karantina-kaniti.json";
        document.body.appendChild(anchor);
        try { anchor.click(); }
        finally { anchor.remove(); }
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      setExportNotice("");
    } catch {
      setExportNotice("Yerel inceleme kopyası indirilemedi.");
    }
  }

  return (
    <section className="mx-auto mt-6 w-full max-w-5xl border border-cyan-900/70 bg-slate-950/80 p-5 text-xs text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[.28em] text-cyan-400">
            AURA GELİŞİM İNCELEMESİ
          </p>
          <p className="mt-2 text-slate-400">Gelişim önerileri · HUD yalnızca taramayı başlatabilir. Sahip onayı ve imzalama ayrı yetkilerdir.</p>
          <p className="mt-2 text-[10px] text-cyan-300">
            {discoveryCount === null ? "Keşif ve statik paket bilgisi doğrulanmadı."
              : <>GitHub öneri kuyruğu: {discoveryCount} · Statik paket kaydı: {staticReady.length}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button"
            aria-pressed={continuous ? continuous.state === "RUNNING" : undefined}
            disabled={continuous === null}
            onClick={() => void monitor.current?.toggle()}
            className="rounded border border-cyan-800 px-3 py-2 text-cyan-300 hover:border-cyan-400 disabled:opacity-50">
            <span className={continuous?.state === "RUNNING" ? "inline-block animate-pulse" : ""}>
              {continuous?.state === "RUNNING" ? "● " : "○ "}
            </span>
            {continuous?.state === "RUNNING"
              ? "SÜREKLİ MCP YETENEK GELİŞTİRME · AÇIK"
              : continuous ? "SÜREKLİ MCP YETENEK GELİŞTİRME · KAPALI"
                : "SÜREKLİ MCP YETENEK GELİŞTİRME · DURUM DOĞRULANMADI"}
          </button>
          {continuous && <span role="status" className="text-[10px] text-cyan-300">
            Taranan: {continuous.scanned_candidates} · Kuyrukta: {continuous.queued_packages}
            {" · "}Aktif: {continuous.active_count}
          </span>}
          {continuousState.kind === "checking" && <span role="status">Gelişim durumu kontrol ediliyor…</span>}
          {continuousState.kind === "unavailable" && <div>
            <p role="status" className="text-amber-300">{continuousState.changeUnconfirmed
              ? "İstenen değişiklik doğrulanamadı. Yeniden değiştirmeden önce durumu kontrol et."
              : "Gelişim durumu alınamadı."}</p>
            <button type="button" className="astral-pill" onClick={() => void monitor.current?.refresh()}>
              Durumu yeniden kontrol et
            </button>
          </div>}
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
            if (!expanded) void refresh();
            else { reviewRequest.current?.abort(); setSnapshot(null); setComparisonBaseline(null); setLoading(false); }
          }}
          className="rounded border border-cyan-800 px-3 py-2 text-cyan-300 hover:border-cyan-400"
        >
          {expanded ? "İNCELEMEYİ KAPAT" : "HEDEFLERİ VE HAFIZAYI İNCELE"}
        </button>
      </div>
      {expanded && (
        <div className="mt-5 space-y-3 border-t border-cyan-950 pt-4">
          <OfflineImageExamplePanel />
          <MemoryReflectionPanel />
          <ActivationReadinessPanel />
          <div className="flex flex-wrap items-center gap-2">
            <div role="status" className="text-slate-400">{loading ? "İnceleme bilgileri alınıyor…" : message}</div>
            <button type="button" className="astral-pill" disabled={loading}
              onClick={() => void refresh()}>
              {tree ? "İncelemeyi yenile" : "İncelemeyi yeniden dene"}
            </button>
          </div>
          <EvolutionReviewComparison baseline={comparisonBaseline} current={tree}
            onPin={() => { if (tree && !loading) setComparisonBaseline(tree); }}
            onClear={() => setComparisonBaseline(null)} />
          {tree && (
            <>
              <div className="flex flex-wrap gap-4 text-cyan-300">
                <span>Mod: {tree.modeLabel}</span>
                <span>Öneri: {tree.proposalCount}</span>
                <span>Yetki: YOK</span>
              </div>
              <EvolutionEvidenceLookup view={tree} />
              {tree.groups.map(group => (
                <div key={group.goal_id} className="rounded border border-cyan-950 p-3">
                  <h3 className="text-cyan-200">{group.categoryLabel} · {group.evidence_count} bulgu</h3>
                  <p className="mt-1 break-all text-[10px] text-slate-500">
                    Öneri kimlikleri: {group.proposal_ids.join(", ")}
                  </p>
                  <p className="mt-2 text-amber-300">
                    Yerel sahip incelemesi gerekli
                  </p>
                </div>
              ))}
            </>
          )}
          {discovered.length > 0 && (
            <div className="space-y-2 border-t border-cyan-950 pt-4">
              <h3 className="text-cyan-300">ÜCRETSİZ MCP / GITHUB / PYPI KEŞFİ · ÖNERİ: {discoveryCount}</h3>
              {discovered.slice(0, 20).map((item) => (
                <div key={item.proposal_id} className="rounded border border-cyan-950 p-3">
                  <a href={item.url} target="_blank" rel="noopener noreferrer"
                     className="text-cyan-200 underline">{item.repository}</a>
                  <div className="mt-1 text-[10px] text-slate-400">
                    Lisans: {item.license} · Kaynaktan: {item.capability_hint} · {item.description}
                    {item.stars != null ? " · ⭐ " + item.stars : ""}
                  </div>
                  <EvolutionSourceEvidence proposal={item} packages={staticReady} />
                </div>
              ))}
            </div>
          )}
          {staticReady.length > 0 && (
            <div className="space-y-2 border-t border-cyan-950 pt-4">
              <h3 className="text-amber-300">DEPO DIŞI STATİK PAKETLER · BAĞIMSIZ DOĞRULAMA BEKLENİYOR</h3>
              {staticReady.map((candidate) => (
                <div key={candidate.repository} className="rounded border border-amber-900 p-3">
                  <p className="font-medium text-cyan-200">{candidate.repository}</p>
                  <p className="mt-1 text-slate-400">
                    {candidate.license} · Giriş noktası önerisi: {candidate.entrypoint_hint}
                  </p>
                  <p className="break-all font-mono text-[10px] text-slate-500">
                    SHA-256: {candidate.source_sha256}
                  </p>
                  <p className="mt-2 text-amber-300">
                    STATİK KONTROL · BAĞIMSIZ YALITILMIŞ ORTAM DOĞRULAMASI VE PASSKEY GEREKLİ
                  </p>
                </div>
              ))}
            </div>
          )}
          {drafts.length > 0 && (
            <div className="space-y-3 border-t border-cyan-950 pt-4">
              <h3 className="text-amber-300">KARANTİNA · SAHİP İNCELEMESİ BEKLENİYOR</h3>
              <p>İmzasız yerel JSON kopyasına yalnızca kaynak özetleri ve önerilen test sayıları girer. Bu dosya onay veya test sonucu değildir.</p>
              <button type="button" className="astral-pill" disabled={loading || !evidence.drafts.length}
                onClick={downloadEvidence}>İnceleme özetini yerel indir ({evidence.drafts.length})</button>
              {exportNotice && <p role="status">{exportNotice}</p>}
              {drafts.map(draft => (
                <div key={draft.draft_id} className="rounded border border-amber-900 p-3">
                  <p className="text-cyan-100">{draft.tool_name} · {draft.test_count} test</p>
                  <p className="break-all font-mono text-[10px] text-slate-500">
                    SHA-256: {draft.source_sha256}
                  </p>
                  <p className="text-amber-300">
                    Onay yok · Bağımsız doğrulama yok · Sahip incelemesi bekleniyor
                  </p>
                </div>
              ))}
            </div>
          )}
          <div className="border-t border-amber-950 pt-3">
            <h3 className="text-[11px] font-semibold text-amber-300">
              Çekirdek kaynak kodu değişiklikleri (güvenlik kilidi)
            </h3>
            <p className="mt-1 text-[10px] text-slate-400">
              F2.7 mühürlü sahip güvenlik sınırları ayrıdır. Sürekli MCP Yetenek Geliştirme
              düğmesi çekirdek kaynak kodunu değiştirmez, imza üretmez veya güvenlik kilidini açmaz.
            </p>
          </div>
          <div className="border-t border-cyan-950 pt-3">
            <p className="mb-2 text-[11px] text-slate-400">
              Passkey doğrulaması ayrı yerel sahip denetim adresinde yapılır.
              Bu bağlantı izin vermez ve araç çalıştırmaz.
            </p>
            <a
              href="http://localhost:8766/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex rounded border border-amber-700 px-4 py-2 text-amber-200 hover:border-amber-400"
            >
              GÜVENİLİR SAHİP İNCELEMESİNİ AÇ
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
