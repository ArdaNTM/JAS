const mobileChecks = [
  ["Şifreli bağlantı", "Telefon veya tablet ile evdeki Core arasındaki bağlantının kimliği ve şifrelemesi ayrı sınanmalı."],
  ["Kısa ömürlü oturum", "Süresi dolan bir oturum artık kullanılamamalı."],
  ["Cihaza özel Owner izni", "Bir telefon için verilen izin başka bir telefona ya da tablete aktarılmamalı."],
  ["Erişimi geri alma", "İzni iptal edilen cihaz artık bağlı olsa bile görev başlatamamalı."],
] as const;

export default function MobileReadinessBoundary({ localReportReceived }: { localReportReceived: boolean }) {
  return <details className="rounded border border-cyan-950 p-2">
    <summary className="cursor-pointer">Telefon ve tablet erişimi · doğrulanmadı</summary>
    <p>{localReportReceived
      ? "Yerel Core raporu alındı. Bu rapor yalnızca yukarıdaki bileşenlerin yerel durumunu kapsar."
      : "Henüz geçerli bir yerel Core raporu gösterilmiyor. Yerel rapor mobil erişim kanıtı değildir."}</p>
    <dl aria-label="Mobil erişim kabul koşulları" className="my-2 space-y-2">
      {mobileChecks.map(([label, requirement]) => <div key={label}>
        <dt>{label}</dt><dd>Bu kontrolde doğrulanmadı. {requirement}</dd>
      </div>)}
    </dl>
    <p>Bu liste bağlantı kurmaz, cihaz eşleştirmez ve oturum bileti üretmez.</p>
  </details>;
}
