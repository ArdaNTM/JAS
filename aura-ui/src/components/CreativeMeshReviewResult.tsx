import type { MeshReview } from "./creativeMeshReview";

export function CreativeMeshReviewResult({ review }: { review: MeshReview }) {
  if (review.status === "missing") return <p role="status">Bu parçada ölçülecek yüzey bulunamadı.</p>;
  if (review.status === "limited") return <p role="status">Parça inceleme sınırını aştı. Kısmi sonuç gösterilmedi.</p>;
  if (review.status !== "measured") return null;
  return <div role="status">
    <dl>
      <dt>Yüzey ağı</dt><dd>{review.meshes}</dd>
      <dt>Üçgen</dt><dd>{review.triangles}</dd>
      <dt>Geçersiz veri</dt><dd>{review.invalid}</dd>
      <dt>Çökmüş üçgen</dt><dd>{review.collapsed}</dd>
      <dt>Açık kenar</dt><dd>{review.open}</dd>
      <dt>İkiden fazla yüzün paylaştığı kenar</dt><dd>{review.overShared}</dd>
      <dt>İki yüzde aynı yönde olan kenar</dt><dd>{review.sameWinding}</dd>
    </dl>
    <p>Her yüzey ağı ayrı ölçülür. Kenar uçları ağın kendi koordinatlarında 0,000001 birimlik aralıklara yuvarlanır.
      Açık kenar tasarımın parçası olabilir; bu inceleme parçalar arası çakışmayı veya üretime uygunluğu doğrulamaz.</p>
  </div>;
}
