import type { createSceneHandTiming } from "../spatial/sceneHandTiming";

export function SceneHandSourceTiming({ source }: {
  source: ReturnType<ReturnType<typeof createSceneHandTiming>["snapshot"]>["source"];
}) {
  return <>
    <div><dt>Alınan kare / kamera kesintisi (oturum)</dt><dd>{source.sampled} / {source.unavailable}</dd></div>
    <div><dt>Örnekler arası uygulama süresi (p95)</dt><dd>{source.captureGapP95Ms ?? "—"} ms</dd></div>
    <div><dt>Seçilen karelerin video zamanı farkı (p95)</dt><dd>{source.videoGapP95Ms ?? "—"} ms</dd></div>
    {source.videoResets > 0 && <div>
      <dt>Video zamanının geri sıçraması (oturum)</dt><dd>{source.videoResets}</dd>
    </div>}
  </>;
}
