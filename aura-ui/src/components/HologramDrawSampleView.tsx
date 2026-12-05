import type { DrawSample } from "./hologramDrawSample";

const ms = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
export default function HologramDrawSampleView({ report }: { report: DrawSample }) {
  return <dl>
    <div><dt>10 saniyede çizilen kare</dt><dd>{report.frames}</dd></div>
    <div><dt>Kare işi süresi (95. yüzdelik)</dt>
      <dd>{report.p95Ms === null ? "Ölçülemedi" : ms.format(report.p95Ms) + " ms"}</dd></div>
    <div><dt>Süresi ölçülen son kareler</dt><dd>{report.durationSamples}</dd></div>
  </dl>;
}
