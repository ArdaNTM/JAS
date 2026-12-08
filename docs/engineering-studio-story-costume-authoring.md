# Öykü kıyafet atölyesi

AURA'da **Diğer paneller → Görüntü stüdyosu → Kıyafet atölyesini aç**.
Daha önce oluşturduğun öykünün JSON dosyasını seç. En fazla on
karakterden yalnız istediğin kişileri düzenle. Kesim ve rengi değiştir,
kumaş bitişini seç ve varsa dikiş desenini ekle. Soldaki kadroyla
karakterler arasında geçebilirsin; düzenlemeyi geri almak yeni bir
karakter oluşturmaz. Önizleme bir renk ve kesim şemasıdır, 3B model
değildir. Panel kapanınca geçici taslak silinir.

**Kıyafet planını incele** ve **İncelenen kıyafet planını indir** ile
öykü ve üretilen tam JSON dosyasının ayrı SHA-256 izlerini al.
Değişiklikten önce görünen iz kullanılmaz. Sonra aynı dosyaları ayrı
yerel üretim adımında kullan:

    python core/scripts/story_narrative_review.py goster --plan plan.json --kiyafet-plani oyku-kiyafetleri.json
    python core/scripts/story_narrative_review.py uret --plan plan.json --onay OYKU_IZI --kiyafet-plani oyku-kiyafetleri.json --kiyafet-onayi KIYAFET_IZI --cikti kendi-sahnem

Üretici, onaylanan JSON baytlarını yeniden okumaz; doğrulanan kopyayı
Blender'a verir. Eşleşmeyen, eski veya eksik iz ile üretime başlamaz.
Dosya yolu, görsel, betik, dış araç ve ağ kaynağı kıyafet planına girmez.
Tarayıcı Blender'ı çalıştırmaz veya dosya göndermeye çalışmaz.

## Gerçek 3B çıktı

- Saha ceketi, atölye önlüğü veya gözlem pelerini değiştirildiğinde
  uygun ayakkabı ve paça çizgisi birlikte gelir.
- Kanvas, keçe ve mumlu kumaşın pürüzlülükleri farklıdır. Seçilen sRGB
  renklerin doğrusal karşılıkları GLB malzemelerine yazılır.
- Çift dikiş ve baklava deseni fotoğraf veya doku değil, kumaş zeminine
  eklenmiş ayrı ve düzenlenebilir, ağırlıklı yüzeylerdir.
- Aksesuarlar, yüz ve klipler aynı kalır. Planda olmayan karakterler
  öyküdeki mevcut varsayılan kıyafetleriyle çıkar. Her düzenlenen
  karakterin paket kaydı ve GLB iskeleti onay izini ayrı taşır.
- Kumaş fiziği, dış görünüm taraması veya rastgele 3B üretim yoktur.

Özgün on karakterlik örnek, `core/tests/fixtures/son-seferin-kiyafetleri.json`:

    python -B -m unittest discover -s core/tests -p "test_story_costume_plan.py" -v
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_costumes_blender.py -- kendi-sahnem oyku-kiyafetleri.json kiyafet-kareleri
    python -B core/scripts/story_godot_export.py --paket kendi-sahnem --cikti kendi-godot
    godot --headless --path kendi-godot --script /tam/yol/verify_story_costumes_godot.gd -- /tam/yol/oyku-kiyafetleri.json

Blender kontrolü yerel kaynakta ve yeniden açılan GLB'de sahnedeki
ağırlıkları, kumaş rengini ve pürüzlülüğü, görünen dikiş geometrisini ve
gerçek animasyon boyunca değişen pozları ölçer. Godot kontrolü
düzenlenebilir sahnelerde gerçek ağırlıkları, yüzey malzemelerini ve
oynatılan gövde hareketini ayrı doğrular.
