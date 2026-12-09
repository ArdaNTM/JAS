# Portre Atölyesi: gerçek ağız biçimi incelemesi

Açık bir ağız fotoğrafı, karakterin gerçekten düzenlenebilir konuşma
hedeflerine sahip olduğunu göstermez. Bu araç aynı kurgusal oyuncunun
iki onaylı sürümünün açık A, geniş E ve kapanış M hedeflerini gerçek
Blender ağlarına uygular. İki sürümde de aynı kadrajda nötr, A, E ve M
kareleri üretilir. Üst ve alt dudak ile ağız içi yüzeyi ayrı ayrı
kendi nötr konumuna göre ölçülür.

## Başlatma ve arşiv doğrulaması

Önce özgün karakterin düzenlenebilir diyalog hedeflerinin her iki onaylı
pakette bulunduğundan emin ol ve [ortak portre çifti](aura-portre-ortak-kadraj.md)
makbuzunu üret. Çıktı yolu mevcut olmayan, kaynaklardan ayrı bir klasör olmalı:

    python core/scripts/story_portrait_review_sheets.py agiz-uret \
      --cift ortak-portre --cift-onayi ORTAK_PORTRE_SHA256 \
      --once-paket onceki-natif-paket --sonra-paket sonraki-natif-paket \
      --oyku onayli-oyku.json --cikti yeni-agiz-raporu

Üretilen SHA-256 izini sakla ve inceleme için agiz-inceleme.html dosyasını
yerelde aç. Klasörü taşıdıktan sonra Blender açmadan doğrulanabilir:

    python core/scripts/story_portrait_review_sheets.py agiz-dogrula \
      --cift ortak-portre --cift-onayi ORTAK_PORTRE_SHA256 \
      --once-paket onceki-natif-paket --sonra-paket sonraki-natif-paket \
      --oyku onayli-oyku.json --inceleme yeni-agiz-raporu \
      --rapor-onayi AGIZ_RAPORU_SHA256

## Kanıtın kapsamı

- Blender nötr iskelet duruşunu kullanır. Ölçülen tek açılan hedef,
  seçilen ağız biçiminin üç bağlı ağındaki aynı isimli ağırlığıdır.
  Farklı sürümlerdeki köşeler birbirine eşlenmez.
- İki sürümdeki tüm ağız pozları tek yakın plan çerçevesine sığar.
  Kamera, ortak portre makbuzunun ön yönünü korur; iki sürümün
  geometrisinden alınan tek dik çerçeveyi ve aynı nötr ışık setini kullanır.
- Geometrik veri 0,1 mm bazında işaretli üç eksen örnekleridir.
  Blender'daki nötr→biçim vektörü, onaylı GLB'nin gömülü ağız hedefine
  Blender dünya eksenlerine dönüştürülerek örnek örnek yeniden bağlanır.
  Renk, içinde bulunulan ışık ve stil farkı bu vektörleri değiştirmez.
- İncelemede en küçük hareket eşiği 0,3 mm; üç boyutlu en büyük ve ortanca
  hareket ve eksen uçları ayrı saklanır. Sonuç ağız açıklığı, ses,
  tüm diyalog zaman çizelgesi, biyometrik kimlik veya oyun kalitesi
  doğrulaması değildir. Yer değiştirmeler gerçek yerel model ölçeğindedir.
- 8 küçük RGB kare ve boyutu sınırlı 18 yerel sayısal dosya. Kamera,
  mikrofon, harici kaynak, bulut modeli, eklenti veya erişim artışı yok.
  Orijinal düzenlenebilir Blender dosyaları açılmaz ve hiçbir kaynak
  model ya da onaylı çift değiştirilmez. Arşiv doğrulaması PNG
  bütünlüğünü ve sayısal kaynak bağını kontrol eder, sahneyi yeniden işlemez.

Yalnızca depo fikstürlerini kullanarak iki gerçek Blender kontrolünü
yeniden üretmek için:

    AURA_RUN_PORTRE_AGIZ_BLENDER=1 python -m pytest -q \
      core/tests/test_story_portrait_review_sheets_mouth.py
