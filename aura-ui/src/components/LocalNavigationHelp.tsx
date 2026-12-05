import { HUD_SHORTCUT_LABELS } from "../voice/reviewTranscript";

export default function LocalNavigationHelp() {
  return <details className="astral-card">
    <summary className="cursor-pointer">Türkçe yerel gezinme kısayolları</summary>
    <p>Bir ifadeyi tek başına Görev / 3B alanına yazıp “Yerel kısayolu aç” düğmesine bas.
      Aynı ifade algılanırsa ses incelemesindeki yerel kısayol düğmesi de kullanılabilir.
      Bu kısayollar görev başlatmaz veya mikrofonu açmaz.</p>
    <ul className="list-disc ps-6">
      {Object.values(HUD_SHORTCUT_LABELS).map(label => <li key={label}>{label}</li>)}
    </ul>
  </details>;
}
