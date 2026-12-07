import type { DrawSample } from "./hologramDrawSample";

const ms = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
export default function HologramDrawSampleView({ report }: { report: DrawSample }) {
  return <dl>
    <div><dt>10 saniyede çizilen kare</dt><dd>{report.frames}</dd></div>
    <div><dt>Kare işi süresi (95. yüzdelik)</dt>
      <dd>{report.p95Ms === null ? "Ölçülemedi" : ms.format(report.p95Ms) + " ms"}</dd></div>
    <div><dt>Süresi ölçülen son kareler</dt><dd>{report.durationSamples}</dd></div>
    <div><dt>El dönüşü kabulünden ilk çizim çağrısına (95. yüzdelik)</dt>
      <dd>{report.gestureToDraw.p95Ms === null ? "Geçerli el çizimi yok" : ms.format(report.gestureToDraw.p95Ms) + " ms"}</dd></div>
    <div><dt>Ölçülen el dönüşü grupları</dt><dd>{report.gestureToDraw.count}</dd></div>
    <div><dt>İlk çizimden önce süresi dolan el dönüşü grupları</dt><dd>{report.undrawnHand.expired}</dd></div>
    <div><dt>İlk çizimden önce sıfırlanan el dönüşü grupları</dt><dd>{report.undrawnHand.reset}</dd></div>
    <div><dt>Sayım kapsamı</dt><dd>Yalnız ölçüm içinde kabul edilip sonuçlanan gruplar sayılır. Çizilmeden bırakılanlar süre hesabına girmez.</dd></div>
    <div><dt>Fare dönüşü kabulünden ilk çizim çağrısına (95. yüzdelik)</dt>
      <dd>{report.mouseToDraw.p95Ms === null ? "Geçerli fare çizimi yok" : ms.format(report.mouseToDraw.p95Ms) + " ms"}</dd></div>
    <div><dt>Ölçülen fare dönüşü grupları</dt><dd>{report.mouseToDraw.count}</dd></div>
  </dl>;
}
