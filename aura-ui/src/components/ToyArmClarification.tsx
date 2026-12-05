import type { ToyArmId } from "./toyArmOperation";

export function ToyArmClarification({ angle, busy, onChoose, onCancel }: {
  angle: number; busy: boolean; onChoose: (id: ToyArmId) => void; onCancel: () => void;
}) {
  return <section className="astral-chips" aria-label="Oyuncak robot kol seçimi">
    <p role="status">Hangi kolu {angle} dereceye getireyim?</p>
    <button className="astral-pill" type="button" disabled={busy} onClick={() => onChoose("toy.arm.left")}>Sol kolu seç</button>
    <button className="astral-pill" type="button" disabled={busy} onClick={() => onChoose("toy.arm.right")}>Sağ kolu seç</button>
    <button className="astral-pill" type="button" onClick={onCancel}>Seçimi iptal et</button>
    <small>Görev alanına “sol kolu” veya “sağ kolu” da yazabilirsin. Seçim yapılana kadar model değişmez.</small>
  </section>;
}
