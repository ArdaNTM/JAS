import type { ExtrusionCapReport } from "./extrusionCapReview";

const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 });

export function ExtrusionCapReview({ report }: { report: ExtrusionCapReport | null }) {
  if (!report) return <p role="status">Bu parçanın iki düz kapak yüzü ölçülemedi.</p>;
  return <section aria-label="Rölyef kapak ölçüleri">
    <dl>
      <dt>Ön yüz alanı</dt><dd>{format.format(report.areaFront)} model birimi² · {report.frontTriangles} üçgen</dd>
      <dt>Arka yüz alanı</dt><dd>{format.format(report.areaBack)} model birimi² · {report.backTriangles} üçgen</dd>
      <dt>Katman kalınlığı</dt><dd>{format.format(report.depth)} model birimi</dd>
    </dl>
    <p>Ölçü seçili katmanın kendi ağından alınır. Fiziksel ölçek, yüzey kapanması ve üretime uygunluk doğrulanmaz.</p>
  </section>;
}
