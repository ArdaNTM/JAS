import { useEffect, useRef, useState } from "react";
import { reviewSemanticIntent } from "../api/client";

type Result = Awaited<ReturnType<typeof reviewSemanticIntent>>;
type Display = { input: string; result: Result };
export type IntentNavigation = "system_status" | "scene_view" | "agenda";
const categoryText: Record<Result["intent"], string> = {
  agenda: "Günlük plan. Yerel takvim panelinde yalnızca kendin seçtiğin dosyayı açabilirsin.",
  system_status: "Sistem durumunu görüntüleme. Herhangi bir tarama veya değişiklik yapılmadı.",
  scene_view: "Açık 3B görünümü inceleme. Uygulanabilir sahne komutları mevcut; yorum tek başına işlem yapmaz.",
  unknown: "Bu cümle için güvenilir, izinli bir kategori bulunamadı.",
};

export default function SemanticIntentReview({ draft, blocked, sceneOpen, onNavigate }: {
  draft: string; blocked: boolean; sceneOpen: boolean; onNavigate: (target: IntentNavigation) => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [display, setDisplay] = useState<Display | null>(null);
  useEffect(() => {
    return () => { request.current?.abort(); request.current = null; };
  }, []);
  const input = draft.trim();
  const shown = display?.input === input ? display.result : null;
  async function inspect() {
    if (busy || blocked || !input || input.length > 400) return;
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setBusy(true);
    setDisplay(null);
    try {
      const result = await reviewSemanticIntent(input, controller.signal);
      if (!controller.signal.aborted) setDisplay({ input, result });
    } catch {
      if (!controller.signal.aborted) setDisplay({ input, result: { status: "unavailable", intent: "unknown" } });
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }
  return <section className="astral-card" aria-label="Yerel niyet önizlemesi">
    <h3>YEREL NİYET ÖNİZLEMESİ</h3>
    <p>Komut alanındaki metni isteğe bağlı olarak yerel modelle sınıflandırır. Görev başlatmaz veya izin vermez.</p>
    <button type="button" className="astral-pill" disabled={busy || blocked || !input || input.length > 400}
      onClick={() => void inspect()}>{busy ? "Niyet yorumlanıyor…" : "Komut taslağını yorumla"}</button>
    {shown && <p role="status">{shown.status === "disabled" ? "Yerel niyet önizlemesi bu kurulumda kapalı."
      : shown.status === "unavailable" ? "Yerel model hazır değil. Komut taslağı değişmedi."
      : categoryText[shown.intent] ?? categoryText.unknown}</p>}
    {shown?.status === "advisory" && shown.intent === "system_status" &&
      <button type="button" className="astral-pill" disabled={blocked}
        onClick={() => onNavigate("system_status")}>Sistem durumunu göster</button>}
    {shown?.status === "advisory" && shown.intent === "agenda" &&
      <button type="button" className="astral-pill" disabled={blocked}
        onClick={() => onNavigate("agenda")}>Yerel takvim panelini aç</button>}
    {shown?.status === "advisory" && shown.intent === "scene_view" && sceneOpen &&
      <button type="button" className="astral-pill" disabled={blocked}
        onClick={() => onNavigate("scene_view")}>Açık sahneye dön</button>}
  </section>;
}
