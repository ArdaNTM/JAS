import { useState } from "react";
import { previewLocalRoute, routeExamples, routeTasks, type RouteTask } from "../models/localRoutePreview";

const taskLabels = { chat: "Sohbet", code: "Kod", vision: "Görsel" };
const modelLabels: Record<string,string> = {
  "local-chat":"Yerel sohbet modeli", "local-code":"Yerel kod modeli",
  "local-vision":"Yerel görsel model", "local-general":"Genel yerel model",
};
export default function LocalRoutePreview() {
  const [task, setTask] = useState<RouteTask>("chat");
  const [offline, setOffline] = useState<readonly string[]>([]);
  const [result, setResult] = useState<ReturnType<typeof previewLocalRoute> | null>(null);
  return <section aria-label="Yerel model seçimi örneği" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Yerel model seçimi örneği</h3>
    <p className="text-sm text-slate-400">
      Kurgusal hazır olma durumuyla bir model seçimini simüle eder. Kurulu modelleri taramaz ve hiçbir modele istek göndermez.
    </p>
    <label className="block text-sm">İş türü
      <select className="ml-2" value={task} onChange={event => {
        const value = routeTasks.find(t => t === event.currentTarget.value);
        if (value) { setTask(value); setResult(null); }
      }}>
        {routeTasks.map(t => <option key={t} value={t}>{taskLabels[t]}</option>)}
      </select>
    </label>
    <fieldset className="text-sm">
      <legend>Hazır olmayan örnek modeller</legend>
      {routeExamples.map(item => <label key={item.id} className="block">
        <input type="checkbox" className="mr-2" checked={offline.includes(item.id)} onChange={event => {
          setOffline(event.currentTarget.checked ? [...offline,item.id] : offline.filter(id => id !== item.id));
          setResult(null);
        }} />{modelLabels[item.id]}
      </label>)}
    </fieldset>
    <button className="astral-pill" type="button" onClick={() => setResult(previewLocalRoute(
      routeExamples.map(item => ({...item, ready: !offline.includes(item.id)})), task,
    ))}>Model seçimini önizle</button>
    {result && <p role="status" className="text-sm">
      {result.selected ? `Örnek seçim: ${modelLabels[result.selected]} (${result.reason === "specialized" ? "uzman" : "yerel yedek"}).`
        : "Göreve uygun, hazır yerel model yok. Buluta geçilmez."}
    </p>}
  </section>;
}
