import { confirmPedestalMargin, parsePedestalMarginCommand, previewPedestalMargin } from "../spatial/envelopePedestalCommand";
import { useEffect, useRef, useState } from "react";
import AssemblyEnvelopeFit from "./AssemblyEnvelopeFit";
import type { EnvelopeMockup } from "../spatial/envelopeMockup";
import { makePedestalAssembly, parsePedestalNumber, type PedestalReport, type Placement } from "../spatial/envelopePedestal";
import { newPedestalHistory, reviewPedestalPlacement, stepPedestalHistory, type PedestalHistory } from "../spatial/envelopePedestalHistory";

import { readPedestalRevision, savePedestalRevision } from "../spatial/envelopePedestalProject";

const fields = {
  width: "Kaide genişliği", depth: "Kaide derinliği", x: "Yanal kaydırma (X)",
  z: "Boyuna kaydırma (Z)", lift: "Üst yüzeyden yükseklik (Y)",
} as const;
function placementInputs({ width, depth, x, z, lift }: Placement) {
  return { width: String(width), depth: String(depth), x: String(x), z: String(z), lift: String(lift) };
}
const format = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 3 });

export function EnvelopePedestalResult({ result }: { result: PedestalReport }) {
  const { plate, block, clearance, contact, overhang } = result;
  const left = Math.min(plate.left, block.left), right = Math.max(plate.right, block.right);
  const front = Math.min(plate.front, block.front), back = Math.max(plate.back, block.back);
  const scale = Math.min(296 / (right - left), 136 / (back - front));
  const sx = (x: number) => 160 + (x - (left + right) / 2) * scale;
  const sy = (z: number) => 80 + (z - (front + back) / 2) * scale;
  const contacts = { outside: "Üstten bakışta örtüşme yok", gap: "Üst yüzeyle arasında boşluk var",
    intersection: "Kutular dikeyde iç içe geçiyor", below: "Kutu kaidenin altında", level: "Kutu kaidenin üst yüzeyiyle aynı seviyede" };
  return <section aria-label="Kaide yerleşimi sonucu">
    <strong>{contacts[contact]}</strong>
    <p>Kaide üstü ile kutu altı arasındaki fark: {format(clearance)} mm.</p>
    <p>Kaide sınırını aşan mesafe (mm): sol {format(overhang.left)}, sağ {format(overhang.right)},
      ön {format(overhang.front)}, arka {format(overhang.back)}.</p>
    <svg viewBox="0 0 320 160" width="320" height="160" className="max-w-full" role="img"
      aria-label="Üstten görünüm: kaide dolu çizgi, kutu kesikli çizgi">
      {[plate, block].map((r, i) => <rect key={i} x={sx(r.left)} y={sy(r.front)}
        width={sx(r.right) - sx(r.left)} height={sy(r.back) - sy(r.front)}
        fill={i === 0 ? "#145781" : "none"} stroke={i === 0 ? "#92e3ef" : "#ffd785"}
        strokeDasharray={i === 0 ? undefined : "6 3"} />)}
    </svg>
  </section>;
}

export function PedestalMarginPreview({ proposal, onApply, onDiscard }: {
  proposal: NonNullable<ReturnType<typeof previewPedestalMargin>>; onApply: () => void; onDiscard: () => void;
}) {
  const prior = proposal.base.current!.placement;
  const next = proposal.next.current!.placement;
  return <section aria-label="Kenar payı önizlemesi">
    <strong>Önizleme: henüz uygulanmadı</strong>
    <p>Kaide kutuya göre ortalanacak. Her kenarda {format(proposal.command.marginMm)} mm pay kalacak.
      Kutu ölçüleri ve dikey açıklık değişmeyecek.</p>
    <dl>{(["width", "depth", "x", "z"] as const).map(field =>
      <div key={field}><dt>{fields[field]}</dt><dd>{format(prior[field])} → {format(next[field])} mm</dd></div>)}</dl>
    <button type="button" className="astral-pill" onClick={onApply}>Kenar payını uygula</button>
    <button type="button" className="astral-pill" onClick={onDiscard}>Önizlemeden vazgeç</button>
  </section>;
}

export default function EnvelopePedestalCheck({ draft, restored }: { draft: EnvelopeMockup; restored?: PedestalHistory }) {
  const [values, setValues] = useState(() => restored?.current ? placementInputs(restored.current.placement) : ({
    width: String(Math.round(Math.min(10000, draft.dimensionsMm.width + 10) * 1000) / 1000),
    depth: String(Math.round(Math.min(10000, draft.dimensionsMm.depth + 10) * 1000) / 1000), x: "0", z: "0", lift: "0",
  }));
  const [history, setHistory] = useState(() => restored ?? newPedestalHistory());
  const [dirty, setDirty] = useState(false);
  const review = dirty ? null : history.current;
  const scope = useRef<HTMLElement>(null);
  const pending = useRef(false);
  const revision = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const [opened, setOpened] = useState<PedestalHistory | null>(null);
  const [fileMessage, setFileMessage] = useState("");
  const fileEpoch = useRef(0);
  const [command, setCommand] = useState("");
  const [proposal, setProposal] = useState<ReturnType<typeof previewPedestalMargin>>(null);
  const [commandMessage, setCommandMessage] = useState("");
  function discardCommand() { setProposal(null); setCommandMessage(""); }
  function previewCommand() {
    discardCommand();
    const parsed = parsePedestalMarginCommand(command);
    if (!review || !parsed || !scope.current?.isConnected || scope.current.closest("details:not([open])")) {
      setCommandMessage("Örnekteki gibi, 0 ile 1.000 mm arasında tek bir kenar payı yaz."); return;
    }
    const candidate = previewPedestalMargin(draft, history, parsed);
    if (candidate) setProposal(candidate);
    else setCommandMessage("Yeni geçerli bir yerleşim oluşmadı. Açık ölçüyü ve kaidenin boyut sınırını kontrol et.");
  }
  function applyCommand() {
    if (!proposal || !review || !scope.current?.isConnected || scope.current.closest("details:not([open])")) return;
    const next = confirmPedestalMargin(draft, history, proposal);
    if (!next?.current) { discardCommand(); return; }
    revision.current++;
    discardFile();
    discardCommand();
    setValues(placementInputs(next.current.placement));
    setHistory(next); setInvalid(false); setExportMessage("");
  }
  function discardFile() { fileEpoch.current++; setOpened(null); setFileMessage(""); }
  async function openRevision(file: File) {
    const panel = scope.current;
    const epoch = ++fileEpoch.current;
    setOpened(null);
    setFileMessage("Yerleşim dosyası okunuyor…");
    const result = await readPedestalRevision(file, draft);
    if (epoch !== fileEpoch.current || !panel?.isConnected || panel.closest("details:not([open])")) return;
    if (result.kind === "ready") {
      setOpened(result.history); setFileMessage("");
    } else {
      setFileMessage(result.kind === "different-box" ? "Dosyadaki kutu ölçüleri açık taslakla eşleşmiyor."
        : "Geçerli bir yerleşim dosyası açılamadı.");
    }
  }
  function saveRevision() {
    if (!review || !scope.current?.isConnected || scope.current.closest("details:not([open])")) return;
    const file = savePedestalRevision(draft, history);
    if (!file) return;
    try {
      const url = URL.createObjectURL(file);
      try {
        const link = document.createElement("a");
        link.href = url; link.download = "aura-kaide-yerlesimi.json"; link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch { setExportMessage("Düzenlenebilir yerleşim dosyası hazırlanamadı."); }
  }
  useEffect(() => {
    const details = scope.current?.closest("details");
    if (!details) return;
    const discardClosedReview = () => {
      if (!details.open) {
        revision.current++;
        discardFile();
        discardCommand();
        setCommand("");
        setHistory(newPedestalHistory());
        setDirty(true);
        setExportMessage("");
      }
    };
    details.addEventListener("toggle", discardClosedReview);
    return () => { revision.current++; fileEpoch.current++; details.removeEventListener("toggle", discardClosedReview); };
  }, []);
  async function downloadAssembly() {
    const panel = scope.current;
    if (!review || !panel || pending.current || panel.closest("details:not([open])")) return;
    const run = revision.current;
    pending.current = true;
    setExporting(true);
    setExportMessage("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (run !== revision.current || !panel.isConnected || panel.closest("details:not([open])")) return;
      const meshes = makePedestalAssembly(draft, review.placement);
      if (!meshes) throw new Error();
      const bytes = await exportCreativeGlb(meshes.assembly);
      if (run !== revision.current || !panel.isConnected || panel.closest("details:not([open])")) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "aura-temsili-kutu-ve-kaide.glb";
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setExportMessage("İncelenen iki parçalı GLB indirmeye hazır.");
    } catch {
      if (run === revision.current && panel.isConnected) setExportMessage("Yerleşim dosyası hazırlanamadı.");
    } finally {
      pending.current = false;
      if (panel.isConnected) setExporting(false);
    }
  }
  const [invalid, setInvalid] = useState(false);
  function restore(direction?: "undo" | "redo") {
    const next = direction ? stepPedestalHistory(history, direction) : history;
    if (!next.current || (direction && next === history)) return;
    const { width, depth, x, z, lift } = next.current.placement;
    revision.current++;
    discardFile();
    discardCommand();
    setValues({ width: String(width), depth: String(depth), x: String(x), z: String(z), lift: String(lift) });
    setHistory(next); setDirty(false); setInvalid(false); setExportMessage("");
  }
  return <section ref={scope} aria-label="Temsili kaide yerleşimi">
    <p>İki eksen hizalı kutunun ağ sınırlarını karşılaştırır. Kaide 5 mm yüksekliğindedir.
      Bu bir yük, denge veya üretim testi değildir; kaynak taslağı veya tek kutu dosyasını değiştirmez.</p>
    <fieldset><legend>Yerleşim ölçüleri (mm)</legend>
      {(Object.keys(fields) as (keyof typeof fields)[]).map(field => <label key={field}>{fields[field]} (mm)
        <input type="text" inputMode="decimal" maxLength={10} value={values[field]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [field]: value })); revision.current++; discardFile(); discardCommand(); setDirty(true); setInvalid(false); setExportMessage("");
        }} />
      </label>)}
      <button type="button" className="astral-pill" onClick={() => {
        const { width, depth, x, z, lift } = values;
        const placement = {
          width: parsePedestalNumber(width), depth: parsePedestalNumber(depth),
          x: parsePedestalNumber(x), z: parsePedestalNumber(z), lift: parsePedestalNumber(lift),
        };
        const next = reviewPedestalPlacement(draft, history, placement);
        revision.current++;
        discardFile();
        discardCommand();
        if (next) setHistory(next);
        setDirty(!next); setInvalid(!next); setExportMessage("");
      }}>Yerleşimi kontrol et</button>
      <button type="button" className="astral-pill" disabled={!dirty || !history.current}
        onClick={() => restore()}>Son incelenen ölçülere dön</button>
      <button type="button" className="astral-pill" disabled={dirty || !history.past.length}
        onClick={() => restore("undo")}>Yerleşimi geri al</button>
      <button type="button" className="astral-pill" disabled={dirty || !history.future.length}
        onClick={() => restore("redo")}>Yerleşimi yinele</button>
      <p>Yalnız incelenmiş yerleşimler bu açık taslakta tutulur. Kapanınca geçmiş silinir.</p>
    </fieldset>
    <label>Kaydedilmiş yerleşimi aç <input type="file" accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
      if (file) void openRevision(file);
    }} /></label>
    <p>Dosya yalnız aynı kutu boyutlarında açılır; geçmişi, resmi veya kalibrasyonu içermez.</p>
    {fileMessage && <p role="status">{fileMessage}</p>}
    {opened?.current && <section aria-label="Dosyadaki yerleşim önizlemesi">
      <strong>Dosyadaki ölçüler henüz uygulanmadı</strong>
      <dl>{(Object.keys(fields) as (keyof typeof fields)[]).map(field =>
        <div key={field}><dt>{fields[field]}</dt><dd>{format(opened.current!.placement[field])} mm</dd></div>)}</dl>
      <EnvelopePedestalResult result={opened.current.report} />
      <button type="button" className="astral-pill" onClick={() => {
        if (!opened.current || !scope.current?.isConnected || scope.current.closest("details:not([open])")) return;
        const { width, depth, x, z, lift } = opened.current.placement;
        revision.current++;
        setValues({ width: String(width), depth: String(depth), x: String(x), z: String(z), lift: String(lift) });
        setHistory(opened); setDirty(false); setInvalid(false); setExportMessage(""); discardFile(); discardCommand();
      }}>Dosyadaki yerleşimi uygula ve geçmişi sıfırla</button>
      <button type="button" className="astral-pill" onClick={discardFile}>Dosya önizlemesini kapat</button>
    </section>}
    {invalid && <p role="status">Kaide boyutları 1–10.000 mm, yatay kaydırma ±10.000 mm ve yükseklik farkı ±5.000 mm arasında olmalı.</p>}
    {review && <>
      <fieldset><legend>Türkçe yerleşim komutu</legend>
        <label>Kenar payı komutu
          <input type="text" maxLength={100} value={command} onChange={event => {
            setCommand(event.currentTarget.value); discardCommand();
          }} />
        </label>
        <p>Örnek: Kaidenin her kenarında 5,25 mm pay bırak.</p>
        <button type="button" className="astral-pill" disabled={!command.trim()} onClick={previewCommand}>Kenar payını önizle</button>
        {commandMessage && <p role="status">{commandMessage}</p>}
        {proposal && <PedestalMarginPreview proposal={proposal} onApply={applyCommand} onDiscard={discardCommand} />}
      </fieldset>
      <EnvelopePedestalResult result={review.report} />
      <AssemblyEnvelopeFit key={Object.values(review.placement).join(":")} build={() => makePedestalAssembly(draft, review.placement)?.assembly ?? null} />
      <button type="button" className="astral-pill" onClick={saveRevision}>İncelenen kutu ve kaide projesini JSON olarak indir</button>
      <button type="button" className="astral-pill" disabled={exporting} onClick={() => void downloadAssembly()}>
        {exporting ? "Yerleşim dosyası hazırlanıyor…" : "İncelenen kutu ve kaideyi GLB olarak indir"}
      </button>
    </>}
    {exportMessage && <p role="status">{exportMessage}</p>}
  </section>;
}
