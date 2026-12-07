import { useCallback, useEffect, useRef, useState } from "react";
import OfflineImageExamplePanel from "./OfflineImageExamplePanel";
import MemoryReflectionPanel from "./MemoryReflectionPanel";
import ActivationReadinessPanel from "./ActivationReadinessPanel";
import { quarantineEvidence } from "./quarantineEvidence";
import { evolutionReviewSnapshot, type EvolutionReviewSnapshot } from "./evolutionReviewSnapshot";
import {
  getDiscoveryProposals, getVerifiedEvolutionPackages,
  getContinuousEvolutionStatus, setContinuousEvolution,
  type ContinuousEvolutionStatus,
  type DiscoveryProposal, type StaticEvolutionPackage,
} from "../api/client";

interface ReviewRead {
  controller: AbortController;
  snapshot: EvolutionReviewSnapshot | null;
}

/**
 * AURA HUD has NO approval authority. The OS-owner WebAuthn review surface
 * lives on another origin in an independently started owner control plane.
 */
export default function EvolutionReviewPanel() {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const reviewRead = useRef<ReviewRead | null>(null);
  const [snapshot, setSnapshot] = useState<EvolutionReviewSnapshot | null>(null);
  const [message, setMessage] = useState("Gelişim incelemesi yalnızca görüntüleme modundadır.");
  const [exportNotice, setExportNotice] = useState("");
  const [discovered, setDiscovered] = useState<DiscoveryProposal[]>([]);
  const [continuous, setContinuous] = useState<ContinuousEvolutionStatus | null>(null);
  const [continuousBusy, setContinuousBusy] = useState(false);
  const [continuousError, setContinuousError] = useState("");
  const [discoveryCount, setDiscoveryCount] = useState(0);
  const [staticReady, setStaticReady] = useState<StaticEvolutionPackage[]>([]);
  const refreshContinuous = useCallback(async () => {
    try {
      const current = await getContinuousEvolutionStatus();
      setContinuous(current);
      setContinuousError("");
    } catch {
      setContinuous(null);
    }
  }, []);
  const toggleContinuous = useCallback(async () => {
    setContinuousBusy(true);
    try {
      const next = await setContinuousEvolution(continuous?.state !== "RUNNING");
      setContinuous(next);
      setContinuousError("");
    } catch (error) {
      setContinuousError(error instanceof Error ? error.message : "Sürekli mod açılamadı");
    } finally {
      setContinuousBusy(false);
    }
  }, [continuous?.state]);
  const refreshDiscovered = useCallback(async () => {
    try {
      const result = await getDiscoveryProposals();
      setDiscovered(result.items);
      setDiscoveryCount(result.proposal_count);
      const ready = await getVerifiedEvolutionPackages();
      if (ready.activation_performed) {
        throw new Error("Untrusted static review must not authorize tool execution");
      }
      setStaticReady(ready.items);
    } catch {
      // Local discovery may be independently disabled; no false readiness.
    }
  }, []);
  useEffect(() => {
    void refreshDiscovered();
    void refreshContinuous();
    const discoveryTimer = window.setInterval(() => void refreshDiscovered(), 15000);
    const statusTimer = window.setInterval(() => void refreshContinuous(), 5000);
    return () => {
      window.clearInterval(discoveryTimer);
      window.clearInterval(statusTimer);
    };
  }, [refreshDiscovered, refreshContinuous]);

  const retireReview = useCallback(() => {
    const previous = reviewRead.current;
    reviewRead.current = null;
    previous?.controller.abort();
  }, []);
  useEffect(() => retireReview, [retireReview]);

  const refresh = useCallback(async () => {
    retireReview();
    const read: ReviewRead = { controller: new AbortController(), snapshot: null };
    reviewRead.current = read;
    setLoading(true);
    setSnapshot(null);
    setExportNotice("");
    try {
      const options: RequestInit = { method: "GET", headers: { Accept: "application/json" },
        cache: "no-store", signal: read.controller.signal };
      const [goals, drafts] = await Promise.all([
        fetch("/api/evolution/goals", options),
        fetch("/api/evolution/drafts", options),
      ]);
      if (reviewRead.current !== read) return;
      if (!goals.ok || !drafts.ok) {
        setMessage("Hedef veya karantina verisi alınamadı. Yeniden denemek için incelemeyi kapatıp aç.");
        return;
      }
      const payload = await Promise.all([goals.json(), drafts.json()]);
      if (reviewRead.current !== read) return;
      const verified = evolutionReviewSnapshot(...payload);
      read.snapshot = verified;
      setSnapshot(verified);
      setMessage(verified.tree.mode === "disabled" && verified.draftsDisabled
        ? "Hedef ve karantina incelemesi devre dışı."
        : "Yalnızca inceleme verisi gösteriliyor. Bu kayıtlar yetki, test sonucu veya çalıştırma kanıtı değildir.");
    } catch {
      if (reviewRead.current !== read) return;
      setSnapshot(null);
      setMessage("Hedef ve karantina verisi doğrulanamadı. İnceleme özeti gösterilmedi.");
    } finally {
      if (reviewRead.current === read) setLoading(false);
    }
  }, [retireReview]);

  const tree = snapshot?.tree;
  const drafts = snapshot?.drafts ?? [];
  const evidence = quarantineEvidence(drafts);
  function downloadEvidence() {
    if (!snapshot || reviewRead.current?.snapshot !== snapshot || loading || !evidence.drafts.length) return;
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
            EVOLUTION / PRIMAL ANCHOR
          </p>
          <p className="mt-2 text-slate-400">Gelişim önerileri · HUD yalnızca taramayı başlatır; Owner onayı ve imzalama ayrı yetkilerdir.</p>
          <p className="mt-2 text-[10px] text-cyan-300">
            GitHub öneri kuyruğu: {discoveryCount} · Statik paketi hazır: {staticReady.length}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button"
            aria-pressed={continuous?.state === "RUNNING"}
            disabled={continuousBusy || continuous === null}
            onClick={() => void toggleContinuous()}
            className="rounded border border-cyan-800 px-3 py-2 text-cyan-300 hover:border-cyan-400 disabled:opacity-50">
            <span className={continuous?.state === "RUNNING" ? "inline-block animate-pulse" : ""}>
              {continuous?.state === "RUNNING" ? "● " : "○ "}
            </span>
            {continuous?.state === "RUNNING"
              ? "SÜREKLİ MCP YETENEK GELİŞTİRME · AÇIK"
              : "SÜREKLİ MCP YETENEK GELİŞTİRME · KAPALI"}
          </button>
          {continuous && <span role="status" className="text-[10px] text-cyan-300">
            Taranan: {continuous.scanned_candidates} · Kuyrukta: {continuous.queued_packages}
            {" · "}Aktif: {continuous.active_count}
          </span>}
          {continuousError && <span role="alert" className="text-amber-300">{continuousError}</span>}
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
            if (expanded) {
              retireReview();
              setLoading(false);
              setSnapshot(null);
              setExportNotice("");
            } else void refresh();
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
          <div role="status" className="text-slate-400">{loading ? "Hedefler alınıyor…" : message}</div>
          {tree && (
            <>
              <div className="flex flex-wrap gap-4 text-cyan-300">
                <span>Hedef incelemesi: {tree.mode === "disabled" ? "devre dışı" : "salt okunur"}</span>
                <span>Öneri: {tree.proposal_count ?? 0}</span>
                <span>Yetki: YOK</span>
              </div>
              {(tree.groups ?? []).map(group => (
                <div key={group.goal_id} className="rounded border border-cyan-950 p-3">
                  <h3 className="text-cyan-200">{group.category} · {group.evidence_count} bulgu</h3>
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
                    {item.license} · {item.capability_hint} · {item.description}
                    {item.stars != null ? " · ⭐ " + item.stars : ""}
                  </div>
                  <div className="mt-2 text-[10px] text-amber-300">
                    {item.package_status === "READY_FOR_OWNER_REVIEW"
                      ? "STATİK TARAMA TAMAMLANDI · OWNER / BAĞIMSIZ SANDBOX ATTESTATION BEKLİYOR"
                      : item.package_status === "STAGING_REJECTED"
                        ? "STAGING REDDEDİLDİ · KAYNAK GÜVENLİĞİ DOĞRULANMADI"
                        : "İNCELEME / STAGING BEKLİYOR"} · KOD ÇALIŞTIRILMADI
                  </div>
                </div>
              ))}
            </div>
          )}
          {staticReady.length > 0 && (
            <div className="space-y-2 border-t border-cyan-950 pt-4">
              <h3 className="text-amber-300">DEPO DIŞI STATİK PAKETLER · ATTESTATION BEKLİYOR</h3>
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
                    STATİK KONTROL · BAĞIMSIZ SANDBOX ATTESTATION VE PASSKEY GEREKLİ
                  </p>
                </div>
              ))}
            </div>
          )}
          {snapshot?.draftsDisabled && <p>Karantina incelemesi devre dışı.</p>}
          {drafts.length > 0 && (
            <div className="space-y-3 border-t border-cyan-950 pt-4">
              <h3 className="text-amber-300">KARANTİNA / OWNER REVIEW BEKLİYOR</h3>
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
                    Onay: yok · Bağımsız doğrulama: yok · Durum: yerel sahip incelemesi bekleniyor
                  </p>
                </div>
              ))}
            </div>
          )}
          <div className="border-t border-amber-950 pt-3">
            <h3 className="text-[11px] font-semibold text-amber-300">
              Çekirdek Kaynak Kodu Mutasyonu (Güvenlik Kilidi)
            </h3>
            <p className="mt-1 text-[10px] text-slate-400">
              F2.7 mühürlü Owner güvenlik sınırları ayrıdır. Sürekli MCP Yetenek Geliştirme
              düğmesi çekirdek kaynak kodunu değiştirmez, imza üretmez veya güvenlik kilidini açmaz.
            </p>
          </div>
          <div className="border-t border-cyan-950 pt-3">
            <p className="mb-2 text-[11px] text-slate-400">
              Gerçek passkey doğrulaması ayrı, yerel owner-control-plane origin'inde yapılır.
              Bu bağlantı hiçbir izin veya tool çalıştırma işlemi yapmaz.
            </p>
            <a
              href="http://localhost:8766/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex rounded border border-amber-700 px-4 py-2 text-amber-200 hover:border-amber-400"
            >
              TRUSTED OWNER REVIEW AÇ
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
