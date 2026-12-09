# Portre Atölyesi: bölgesel yakın plan görüntü farkı

Aynı konuşma biçiminin iki Blender çıktısı farklı görünüyorsa bu farkın
bir kısmı, iki nötr portrede zaten görülebilir. Bu inceleme ikisini ayırır:
sabit çekimdeki ham RGB farkı ve iki sürümün nötr görünüşünü çıkardıktan
sonra kalan fark. Bu rapor önceki [gerçek ağız hareketi ölçümünü](aura-portre-agiz.md)
değiştirmez ve tek başına yeni bir ağ değişikliği olduğunu iddia etmez.

## Üret ve doğrula

İki sürüm için onaylı ortak portre ve onaylı yakın plan ağız makbuzlarını,
tam öyküyü ve her iki özgün kaynak paketi sakla. Aracın kendisi Blender
açmaz; Blender ile daha önce alınmış ve SHA-256 ile onaylı yerel kareleri
yeniden sayar.

    python core/scripts/story_portrait_review_sheets.py agiz-goruntu-uret \
      --agiz onceki-agiz-raporu --agiz-onayi AGIZ_SHA256 \
      --cift ortak-portre --cift-onayi ORTAK_PORTRE_SHA256 \
      --once-paket eski-paket --sonra-paket yeni-paket --oyku onayli-oyku.json \
      --cikti yeni-rgb-raporu

Raporun yazdırılan izini sakla; yerelde agiz-rgb-inceleme.html dosyası
dört görseli ve sayısal özetleri gösterir. Çıktı başka bir yerel klasöre
taşındığında da özgün kanıta bağlanabilir:

    python core/scripts/story_portrait_review_sheets.py agiz-goruntu-dogrula \
      --agiz onceki-agiz-raporu --agiz-onayi AGIZ_SHA256 \
      --cift ortak-portre --cift-onayi ORTAK_PORTRE_SHA256 \
      --once-paket eski-paket --sonra-paket yeni-paket --oyku onayli-oyku.json \
      --inceleme tasinan-rgb-raporu --rapor-onayi RGB_SHA256

## Levhayı oku

- Üstte önceki ve sonraki gerçek Blender karesi. Turkuaz sınır, her
  iki sürümdeki ölçülen tüm ağız hedeflerinin yerel ortografik kameraya
  izdüşümünden tekrar hesaplanır. Üç piksellik pay dahil odak ve onu
  çevreleyen sekiz piksellik bilezik ayrı sayılır; görüntüye sığmayan
  bir bölge sessizce kesilmez.
- Alt solda ham fark: her pikselde en çok değişen mutlak RGB kanalı.
  Alt sağda nötre göre fark: önce iki sürümdeki nötr→poz renk değişimleri
  ayrı ayrı bulunur; ardından bu işaretli değişimler birbirinden çıkarılır.
  Bu yüzden ham fark 255, nötre göre fark 510’a kadar çıkabilir.
- Her bölge için 8 kodluk eşik üstü sayı, en yüksek değer, gözlenen %95
  sınırı ve ortalama yazılır. Ekrandaki çerçeve çizgileri sayımı etkilemez.
  Renk farkı algısal renk mesafesi değildir ve geriye kalan değişim
  yalnız geometriden kaynaklanmış sayılmaz: gölge ve örtüşme de etkiler.
- Nötr, A, E ve M için 4 sabit 456×352 RGB levha (her biri en çok
  550.000 bayt). Onaylı vektör makbuzu ve asıl Blender PNG'leri yeniden
  doğrulanır; her çıktı pikseli ve sayaç yeniden hesaplanır. Üretim veya
  doğrulama özgün paketleri değiştirmez ve yeni dosya okuma ya da çalıştırma
  yetkisi vermez. Mikrofon, kamera, ağ ve bulut servisi kullanılmaz.

İsteğe bağlı gerçek Blender sınaması için, [ağız incelemesi](aura-portre-agiz.md)
belgesindeki örnek süreci iki kez çalıştır: özgün İpek, yalnız saç pigmenti
değişen İpek ve yüz biçimi ince yerine köşeli olan İpek. Kapalı yerel
fikstür klasörünün altına stock, pigment, sculpt, pigment-pair,
sculpt-pair, pigment-mouth ve sculpt-mouth dizinlerini koy:

    AURA_PORTRE_RGB_BENCH_ROOT=yerel-fikstur python -m pytest -q \
      core/tests/test_story_portrait_review_sheets_mouth_rgb.py
