# Engineering Studio kıyası, sürüm 1

51 sabit görev [katalogda](../../aura-ui/benchmarks/engineering-studio.v1.mjs) ES-001–ES-051 kimlikleriyle bulunur. Kimlikler korunur; amaç, girdi, beklenen kontrol, kanıt türü ve gerekli kayıt ayrı alanlardır. Sıradan model önizlemesini profesyonel CAD, fiziksel üretim, canlı ses veya ticari ürünle eşdeğerlik olarak kabul etmiyoruz.

```sh
cd aura-ui
node --disable-warning=ExperimentalWarning --experimental-strip-types benchmarks/run-engineering-studio.mjs
```

- **Otomatik:** Sekiz sabit görev. Sentetik düzeltilmiş Türkçe metin el ile girilen 3B komutla aynı koda ulaşır. Lamba parçası/ölçüsü/geri alma, robot ölçeği, GLB yazıp yerel okuyucuda açma ve GLB içindeki grup adları, gerçek STL yeniden okuma ve izinli komutun sınırı ve seçili abajurun açık yüzey kontrolü ölçülür. Node ortamında GLB FileReader uyumluluk katmanı vardır; gerçek tarayıcı ve mikrofon çalıştırılmaz.
- **Üretim girişi:** Kullanıcı arayüzü veya henüz uygulanmamış gerçek iş akışı gerektirir. Her görevin adımı ve ayrı kanıtı listelenir. Destek eksikse sonuç «çalıştırılmadı» kalmalıdır.
- **Donanım:** Windows, gerçek mikrofon, kamera veya yerel GPU gerektiren işler. Kullanıcı donanımı veya izinleri program tarafından kullanılmaz.

Çıktı bir yürütmeden o yürütmeye ölçülen süreyi ve sabit otomatik görevlerin gerçek sonuçlarını verir. Süreler üretim performansı eşiği değildir. Eksik koşullar başarılı sayılmaz. CLI herhangi bir otomatik görev başarısız olursa sıfırdan farklı kod döndürür; diğer sonuçları da yazar. Dosyalar bellekte açılır; kişisel içerik, dış servis veya gerçek cihaz gerektirmez.

Gerçek karşılaştırma yapılmadı; rapor her zaman `comparedToAstra: false` üretir. Doğrudan karşılaştırma imkânı yoksa sonraki bir raporda yalnız kaynaklı tahmini fark verilebilir. GLB/STL model birimleri fiziksel ölçü veya baskı doğrulaması değildir.
