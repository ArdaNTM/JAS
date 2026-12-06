type Controls = {
  topic: string; question: string; scanning: boolean; sessionRemaining?: number;
  recording: boolean; wakeActive: boolean; error: string;
  onClose: () => void; onTopic: (value: string) => void; onQuestion: (value: string) => void;
  onImage: () => void; onHologram: () => void; onGame: () => void; onBriefing: () => void;
  onRead: () => void; onSession: () => void; onRecord: () => void; onWake: () => void;
};

export default function HudCommandControls(props: Controls) {
  const { topic, question, scanning, sessionRemaining, recording, wakeActive, error } = props;
  return <section className="hud-command" aria-label="AURA masaüstü denetimleri">
    <header><strong>AURA / MASAÜSTÜ DENETİMLERİ</strong>
      <button type="button" onClick={props.onClose}>Etkileşimi kapat</button></header>
    <label>Görseli aranacak nesneler <input maxLength={100} value={topic}
      onChange={event => props.onTopic(event.currentTarget.value)} /></label>
    <button type="button" onClick={props.onImage}>Görsel bul ve panelde göster</button>
    <button type="button" onClick={props.onHologram}>3B hologram aç</button>
    <button type="button" onClick={props.onGame}>Oyun stüdyosunu aç</button>
    <small>Görsel araması yalnızca isteğinle Wikimedia Commons'a gider.</small>
    <button type="button" onClick={props.onBriefing}>Günün planı ve kritik uyarılar</button>
    <label>Ekran hakkında ne öğrenmek istiyorsun? <input maxLength={400} value={question}
      onChange={event => props.onQuestion(event.currentTarget.value)} /></label>
    <button type="button" disabled={scanning} onClick={props.onRead}>
      {scanning ? "Ekran inceleniyor…" : "Onayla ve ekranı oku"}</button>
    <button type="button" onClick={props.onSession}>
      {sessionRemaining ? `Ekran okuma oturumunu bitir (${sessionRemaining} okuma kaldı)` :
        "Ekran okuma oturumu aç (90 saniye, en fazla 3 okuma)"}
    </button>
    <small>Yeni yetenekler yalnızca sahip imzası ve bağımsız doğrulama ile etkinleşir.</small>
    <button type="button" onClick={props.onRecord}>{recording ? "Kaydı durdur" : "Bas ve konuş"}</button>
    <button type="button" aria-pressed={wakeActive} onClick={props.onWake}>
      {wakeActive ? "Uyandırma dinlemesini kapat" : "“AURA” ile uyandırmayı aç"}
    </button>
    <small role="status">{wakeActive ? "Uyandırma dinlemesi açık; ses yerelde tanınıyor." : "Uyandırma dinlemesi kapalı."}
      {" "}{sessionRemaining ? "Ekran okuma oturumu açık." : "Ekran okuma için ayrı onay gerekir."}</small>
    <small>Ses komutu yeni ekran izni vermez. Ekran okuma oturumu kendiliğinden yenilenmez.</small>
    {error && <div role="alert" className="hud-error">{error}</div>}
  </section>;
}
