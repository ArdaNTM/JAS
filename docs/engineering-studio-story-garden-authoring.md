# Öykü çatısına kendi bahçeni yerleştir

Ayrıntılı çatı bahçesinde artık hazır dizilim yerine kendi bitkilerini
yerleştirebilirsin. Örnek dosya: core/tests/fixtures/cati-bahce-onayi.json.
Dosyayı kopyala ve bitkilerin yerini, türünü, boyunu veya sulama hattının
görünümünü değiştir. AURA bitkilerin gövdelerini, yapraklarını ve çanaklarını
yeni konum ve boylarda üretir; Blender'da parçalar ayrı düzenlenebilir.

- **mekan:** Öykü planındaki çatı kimliği.
- **sulama_yolu:** Geometriyi göstermek için true, gizlemek için false.
- **bitkiler:** 1–12 benzersiz kimlik. Yatak sol veya sag; tür koku-otu veya
  al-yaprak. Bir yatakta iki türü bir arada kullanabilirsin.
- **x_cm:** Yatağın merkezinden sağa/sola −64…64 cm; **y_cm:** Çatı düzleminde
  20…60 cm; **boy_cm:** Ana gövde boyu 16…54 cm. Aynı yataktaki kökler
  arasında en az 24 cm olmalı. Bu, bütün yaprakların çarpışmadığı anlamına gelmez.

İncele ve iki onay izini al:

    python core/scripts/story_narrative_review.py goster --plan plan.json --bahce-plani bahcem.json

Yalnız incelediğin sürümleri üret:

    python core/scripts/story_narrative_review.py uret --plan plan.json --onay OYKU_IZI --cikti kendi-bahcem --ayrintili-mekan --bahce-plani bahcem.json --bahce-onayi BAHCE_IZI

Bir dosyayı değiştirirsen önce tekrar göster. Hatalı veya eski onaylı
bahçe planı hazır örnekle değiştirilmez. Bahçe dosyası hiç verilmezse
önceki hazır bahçe aynen kalır. Çıkış manifestinde düzenleme planı ve
kaynak izi sadece hedef çatıya yazılır.

    python -m unittest discover -s core/tests -p test_story_garden_plan.py -v
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_garden_plan_blender.py -- kendi-bahcem core/tests/fixtures/cati-bahce-onayi.json

İkinci komuttaki doğrulama, örnek dört bitkinin kaynak ve GLB dosyalarında
gerçek konumunu, boyunu, ayrı parçalarını ve değişmeyen karakter başlangıç
noktalarını ölçer. Bu yerel, kısıtlı bir bahçe düzenleme akışıdır; serbest
biçimli genel modelleme, bitki simülasyonu, fizik veya uzaktan dosya aktarımı
yapmaz.
