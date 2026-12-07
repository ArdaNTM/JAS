import { useState } from "react";
import { reviewDeskPlacement, ROOM_DESK, type DeskPlacementReview, type DeskRevision, type DeskSide } from "./officeDeskRevision";

const labels = { left: "Pencerenin solu", right: "Pencerenin sağı" };
function Plan({ side, label }: { side: DeskSide; label: string }) {
  return <figure>
    <svg viewBox="-1.85 -1.45 3.7 2.85" width="100%" role="img" aria-label={label + ": " + labels[side]}>
      <rect x={-1.76} y={-1.34} width={3.52} height={2.68} fill="none" stroke="currentColor" strokeWidth={.025} />
      <line x1={ROOM_DESK.windowX - .535} x2={ROOM_DESK.windowX + .535} y1={-1.34} y2={-1.34} stroke="#7dd3fc" strokeWidth={.07} />
      <rect x={ROOM_DESK[side] - ROOM_DESK.width / 2} y={ROOM_DESK.z - ROOM_DESK.depth / 2}
        width={ROOM_DESK.width} height={ROOM_DESK.depth} fill="#b68e64" />
    </svg>
    <figcaption>{label}: {labels[side]}</figcaption>
  </figure>;
}

export default function RoomDeskPlacement({ revision, initialProposal, onApply, onUndo }: {
  revision: DeskRevision; initialProposal?: DeskPlacementReview; onApply: (review: DeskPlacementReview) => void; onUndo: (expected: DeskRevision) => void;
}) {
  const [proposal, setProposal] = useState<DeskPlacementReview | null>(initialProposal ?? null);
  const [open, setOpen] = useState(Boolean(initialProposal));
  const review = proposal?.base === revision ? proposal : null;
  const other = revision.side === "left" ? "right" : "left";
  return <details open={open} onToggle={event => {
    const next = event.currentTarget.open;
    setOpen(next);
    if (!next) setProposal(null);
  }}>
    <summary>Çalışma masasını taşı</summary>
    <p>Geçerli konum: {labels[revision.side]}. Yalnız masa ve üzerindeki parçalar taşınır.</p>
    <p>Görev / 3B komutu: “Masayı pencerenin soluna al.”</p>
    <button type="button" className="astral-pill" onClick={() => setProposal(reviewDeskPlacement(revision, other))}>
      {labels[other]} için planı önizle
    </button>
    {review && <section aria-label="Masa konumu karşılaştırması">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        <Plan side={revision.side} label="Önce" /><Plan side={review.side} label="Öneri" />
      </div>
      <button type="button" className="astral-pill" onClick={() => { onApply(review); setProposal(null); }}>Masa konumunu uygula</button>
      <button type="button" className="astral-pill" onClick={() => setProposal(null)}>Vazgeç</button>
    </section>}
    <button type="button" className="astral-pill" disabled={!revision.previous} onClick={() => onUndo(revision)}>Masa konumunu geri al</button>
  </details>;
}
