import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";

export default function LocalGardenAuthoring({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const task = useRef(0);
  const launch = useRef<HTMLButtonElement>(null);
  const usable = visible && !blocked;
  const [frame, setFrame] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function close() {
    task.current += 1;
    setFrame("");
    setBusy(false);
    setError("");
  }

  function closeFromEditor() {
    close();
    requestAnimationFrame(() => { if (!launch.current?.disabled) launch.current?.focus(); });
  }

  useEffect(() => {
    if (!usable) close();
    return () => { task.current += 1; };
  }, [usable]);

  async function open() {
    if (!usable || busy || frame) return;
    const run = ++task.current;
    setBusy(true);
    setError("");
    try {
      const { makeLocalGardenEditorDocument } = await import("../spatial/localGardenEditorDocument");
      const data = await makeLocalGardenEditorDocument();
      if (run === task.current) setFrame(data);
    } catch (reason) {
      if (run === task.current) {
        setError(reason instanceof Error ? reason.message : "Bahçe düzenleyicisi açılamadı.");
      }
    } finally { if (run === task.current) setBusy(false); }
  }

  return (
    <section className="astral-card" aria-label="Yerel çatı bahçesi düzenleyicisi">
      <h3>Çatı bahçesi düzenleyicisi</h3>
      <p>Öyküdeki çatıya bitki yerleştir, yerel üretim izlerini incele ve Blender çıktısını doğrula.</p>
      <p>Dosyalar bu cihazda kalır. İndirmediğin taslak, panel kapanınca temizlenir. Bu araç 3B üretimi başlatmaz.</p>
      {!frame ? <button ref={launch} className="astral-pill" type="button" disabled={!usable || busy} onClick={() => void open()}>
        {busy ? "Düzenleyici açılıyor…" : "Çatı bahçesi düzenleyicisini aç"}
      </button> : <button className="astral-pill" type="button" onClick={closeFromEditor}>Bahçe düzenleyicisini kapat</button>}
      {error && <p role="status">{error}</p>}
      {usable && frame && <iframe
        title="Çatı bahçesi çalışma alanı"
        sandbox="allow-scripts allow-downloads allow-modals"
        referrerPolicy="no-referrer"
        tabIndex={0}
        allow="camera 'none'; microphone 'none'; geolocation 'none'; fullscreen 'none'"
        srcDoc={frame}
        style={{ display: "block", width: "100%", height: "clamp(320px, 68dvh, 880px)", border: "0", marginTop: 12 }}
      />}
    </section>
  );
}
