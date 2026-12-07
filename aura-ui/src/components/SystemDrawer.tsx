import { DrawerVoiceVisibility } from "./drawerVoiceVisibility";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import DeferredImageStudioBoundary from "./DeferredImageStudioBoundary";
import AstralAttestorHealth from "./AstralAttestorHealth";
import { drawerTabIndex } from "./drawerTabKey";
import DrawerPlacementControl, { type DrawerPlacement } from "./DrawerPlacementControl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getCapabilityCenter, getContinuousEvolutionStatus, getSelfPatches, getPendingApprovals,
  type CapabilityCenterResponse, type ContinuousEvolutionStatus, type SelfPatchReview, type PendingApproval } from "../api/client";

export type DrawerSection = "system" | "voice" | "evolution" | "image" | "documents" | "agenda" | "tools" | "games";
const tabs: Array<[DrawerSection, string]> = [
  ["system", "Sistem"], ["voice", "Sohbet ve ses"], ["evolution", "Evrim ve hafıza"], ["image", "Görüntü"], ["documents", "Belgeler"], ["agenda", "Yerel takvim"], ["tools", "Yetenekler"], ["games", "Yerel oyun"],
];

export default function SystemDrawer({ open, onClose, onLeaveVoice, startSection, sections }: {
  open: boolean; onClose: () => void; onLeaveVoice?: () => void; startSection: DrawerSection;
  sections: Record<DrawerSection, ReactNode>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<Partial<Record<DrawerSection, HTMLButtonElement>>>({});
  const [section, setSection] = useState<DrawerSection>(startSection);
  const [imageVisited, setImageVisited] = useState(false);
  useEffect(() => {
    if (!open) setImageVisited(false);
    else if (section === "image") setImageVisited(true);
  }, [open, section]);
  const [roving, setRoving] = useState<DrawerSection>(startSection);
  const [placement, setPlacement] = useState<DrawerPlacement>("right");
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    if (!node.open) node.showModal();
    return () => { if (node.open) node.close(); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    setSection(startSection);
    setRoving(startSection);
    tabButtons.current[startSection]?.focus();
  }, [open, startSection]);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    dialog.current?.scrollTo(0, 0);
  }, [section]);
  const [center, setCenter] = useState<CapabilityCenterResponse | null>(null);
  const [evolution, setEvolution] = useState<ContinuousEvolutionStatus | null>(null);
  const [patches, setPatches] = useState<SelfPatchReview[] | null>(null);
  const [approvals, setApprovals] = useState<PendingApproval[] | null>(null);
  useEffect(() => {
    if (!open || section !== "system") return;
    let alive = true;
    const refresh = () => {
      void getCapabilityCenter().then(value => { if (alive) setCenter(value); }).catch(() => { if (alive) setCenter(null); });
      void getContinuousEvolutionStatus().then(value => { if (alive) setEvolution(value); }).catch(() => { if (alive) setEvolution(null); });
      void getSelfPatches().then(value => { if (alive) setPatches(value.items); }).catch(() => { if (alive) setPatches(null); });
      void getPendingApprovals().then(value => { if (alive) setApprovals(Array.isArray(value) ? value : null); }).catch(() => { if (alive) setApprovals(null); });
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [open, section]);
  if (!open) return null;
  const providers = new Map<string, number>();
  center?.tools.filter(t => t.gateway_registered).forEach(t => providers.set(t.provider_id, (providers.get(t.provider_id) ?? 0) + 1));
  return (
    <dialog ref={dialog} className="astral-drawer" data-placement={placement} aria-labelledby="aura-drawer-heading"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right
          || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      } }}>
      <div className="astral-drawer-heading"><div><small>AURA // YÖNETİM PANELİ</small><h2 id="aura-drawer-heading">Sistem Çekirdeği &amp; Evrim</h2></div><button autoFocus onClick={onClose} type="button" aria-label="Kapat">×</button></div>
      <DrawerPlacementControl placement={placement} onChoose={setPlacement} />
      <div role="tablist" className="astral-drawer-nav" aria-label="Panel bölümleri"
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setRoving(section);
        }}>
        {tabs.map(([id, label], index) => <button key={id} type="button" role="tab" id={"aura-drawer-tab-" + id}
          ref={node => { if (node) tabButtons.current[id] = node; else delete tabButtons.current[id]; }}
          tabIndex={roving === id ? 0 : -1} aria-selected={section === id}
          aria-controls={"aura-drawer-section-" + id}
          onClick={() => {
            if (section === "voice" && id !== "voice") onLeaveVoice?.();
            setSection(id); setRoving(id);
          }}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const next = drawerTabIndex(event.key, index, tabs.length);
            if (next === null) return;
            event.preventDefault();
            const nextId = tabs[next][0];
            setRoving(nextId);
            tabButtons.current[nextId]?.focus();
          }}>{label}</button>)}
      </div>
      <div ref={body} className="astral-drawer-body">
        <section id="aura-drawer-section-system" role="tabpanel" aria-labelledby="aura-drawer-tab-system" tabIndex={0} className="astral-drawer-section" hidden={section !== "system"}>
        <section className="astral-metrics" aria-label="Canlı envanter özeti">
          <div><strong>{evolution?.active_providers?.length ?? "—"}</strong><span>Aktif evrim sağlayıcısı</span></div>
          <div><strong>{approvals?.length ?? "—"}</strong><span>Bekleyen onay</span></div>
          <div><strong>{patches?.length ?? "—"}</strong><span>Self-Patch taslağı</span></div>
        </section>
        <AstralAttestorHealth status={evolution} />
        <section className="astral-card"><h3>AKTİF EVRİM SAĞLAYICILARI</h3>{evolution?.active_providers ? (evolution.active_providers.length ? evolution.active_providers.map(p => <p key={p.repository}>{p.repository} · {p.tool_count} araç</p>) : <p>Aktif evrim sağlayıcısı yok.</p>) : <p>Durum alınamadı.</p>}</section>
        <section className="astral-card"><h3>PERMISSION ENGINE · ONAYLAR</h3>{approvals === null ? <p>Onay kuyruğu alınamadı.</p> : approvals.length === 0 ? <p>Bekleyen onay yok.</p> : approvals.map(a => <article key={a.approval_id}><strong>{a.capability_id}</strong><p>{a.operation_id} · {a.resource_scope}</p><small>{a.status} · {a.approval_id}</small></article>)}<a href="http://localhost:8766/" target="_blank" rel="noopener noreferrer">Bağımsız Owner incelemesini aç</a></section>
        <section className="astral-card"><h3>GATEWAY KAYITLARI</h3>{center ? (providers.size ? Array.from(providers, ([id, count]) => <p key={id}>{id} · {count} araç</p>) : <p>Kayıtlı araç yok.</p>) : <p>Kayıtlar alınamadı.</p>}<small>Kayıtlı olmak yürütme izni anlamına gelmez.</small></section>
        <section className="astral-card"><h3>SELF-PATCH İNCELEME</h3>{patches === null ? <p>İnceleme kuyruğu alınamadı.</p> : patches.length === 0 ? <p>Bekleyen taslak yok.</p> : patches.map(p => <article key={p.draft_id}><strong>{p.path}</strong><p>{p.summary}</p><small>{p.state} · {p.draft_id.slice(0, 12)}</small><p>{p.test_plan}</p></article>)}
        <small>Salt okunur · Bağımsız Owner incelemesi ve release kapısı gerekli.</small></section>
          {sections.system}
        </section>
        {tabs.filter(([id]) => id !== "system").map(([id]) => (
          <section key={id} id={"aura-drawer-section-" + id} role="tabpanel"
            aria-labelledby={"aura-drawer-tab-" + id} tabIndex={0}
            className="astral-drawer-section" hidden={section !== id}>{id === "image"
              ? ((section === id || imageVisited) && <DrawerImageVisibility.Provider value={section === "image"}>
                <DeferredImageStudioBoundary>{sections.image}</DeferredImageStudioBoundary>
              </DrawerImageVisibility.Provider>)
              : id === "voice" ? <DrawerVoiceVisibility.Provider value={section === "voice"}>{sections.voice}</DrawerVoiceVisibility.Provider>
              : id !== "games" || section === id ? sections[id] : null}</section>
        ))}
      </div>
    </dialog>
  );
}
