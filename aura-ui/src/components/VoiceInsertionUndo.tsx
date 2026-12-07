export default function VoiceInsertionUndo({ destination, blocked, onUndo }: {
  destination: "chat" | "task";
  blocked: boolean;
  onUndo: () => void;
}) {
  return <section className="astral-chips" aria-label="Ses metni ekleme denetimi">
    <span role="status">{destination === "chat" ? "Ses metni sohbet taslağına eklendi." : "Ses metni görev taslağına eklendi."} Gönderilmedi.</span>
    <button type="button" className="astral-pill" disabled={blocked}
      onClick={() => { if (!blocked) onUndo(); }}>Ses eklemesini geri al</button>
  </section>;
}
