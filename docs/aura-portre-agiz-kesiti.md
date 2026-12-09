# Portre Atölyesi: seçilen ağız biçiminin taşınabilir odağı

Bir karakterin tam portresi, özgün Blender dosyaları veya diğer
ifadeler paylaşılmadan, örneğin yalnız E biçimindeki dudak farkı
incelemeye hazırlanabilir. Araç yalnız daha önce onay verilmiş
[RGB incelemesindeki](aura-portre-agiz-rgb.md) sabit ağız odağını keser.
Çevre bileziğini, başka pozları, tam portreyi, yerel klasör adlarını,
GLB dosyalarını veya hareket vektörlerini teslim etmez. Kesit yine
görüntü içeriğidir ve kişiye/karaktere ait görsel özellikler taşıyabilir.
Araç ileti göndermez, dosya yüklemez ve yeni erişim vermez.

## Üret: sahibi seçer ve yerelde hazırlar

Aşağıdaki makbuz izleri daha önce alınıp doğrulanmış olmalı. Yalnız
bir biçim seç: dinlen, a, e veya m. Kullanıcıdan alınan bir serbest
kırpma dikdörtgeni, dosya adı, hedef web sitesi veya betik kabul edilmez.

    python core/scripts/story_portrait_review_sheets.py agiz-kesit-uret \
      --rgb onayli-rgb --rgb-onayi RGB_SHA256 \
      --agiz onayli-agiz --agiz-onayi AGIZ_SHA256 \
      --cift onayli-cift --cift-onayi CIFT_SHA256 \
      --once-paket eski-paket --sonra-paket yeni-paket --oyku onayli-oyku.json \
      --bicim e --cikti yeni-e-odagi

Yerel agiz-kesiti.html dosyasında önce ve sonra karelerini, her sürümün
nötr kesitini ve iki fark katmanını gözden geçir. Makbuzun yazdırılan
izini ayrı sakla. Aracın oluşturduğu sekiz dosya yeni bir klasördedir;
kaynak paket ve eski raporlar değiştirilmez.

## Alıcı: yalnız teslim edilen kesiti yeniden sayar

    python core/scripts/story_portrait_review_sheets.py agiz-kesit-dogrula \
      --kesit gelen-e-odagi --kesit-onayi KESIT_SHA256

Bu denetim yerel PNG’leri, fark katmanlarını, ölçümleri ve makbuz izini
yeniden hesaplar. Tam Blender kaynaklarını **görmez ve doğrulamaz**.
Sahibin güvendiği yerden aldığı tam iz yoksa bir başkasının verdiği yeni
bir özet, o içeriğin hangi kaynaktan geldiğini kanıtlamaz.

Sahibi tam kaynaklarıyla kesiti tekrar eşleyebilir:

    python core/scripts/story_portrait_review_sheets.py agiz-kesit-kaynak \
      --kesit gelen-e-odagi --kesit-onayi KESIT_SHA256 \
      --rgb onayli-rgb --rgb-onayi RGB_SHA256 \
      --agiz onayli-agiz --agiz-onayi AGIZ_SHA256 \
      --cift onayli-cift --cift-onayi CIFT_SHA256 \
      --once-paket eski-paket --sonra-paket yeni-paket --oyku onayli-oyku.json

Fark haritasında gördüğün bir pikseli kesin konumuyla iletmek için:

    python core/scripts/story_portrait_review_sheets.py agiz-kesit-konum \
      --kesit gelen-e-odagi --kesit-onayi KESIT_SHA256 --x 75 --y 25

Kesit ve özgün yakın plan koordinatları sıfırdan başlar; sağa ve aşağı
artar. Komut dört RGB örneğini ve iki fark kodunu bildirir,
kaynak görüntünün dışını göstermez. Bu ölçümler hareket vektörü,
algısal renk farkı veya doğal konuşma değerlendirmesi değildir.

## Sınırlar ve yeniden üretim

Altı meta verisiz 8 bit RGB PNG (sabit, yazılımdan bağımsız PNG kodlaması), bir makbuz ve bir
betiksiz yerel HTML sayfası. Her PNG en fazla 160.000 bayt. Kaynak izleri
ve odak koordinatları bir doğrulama yardımcısıdır; kesit tek başına
imzalı taşıyıcı sertifikası değildir. Blender, ağ, kamera, mikrofon,
harici model veya eklenti gerektirmez.

Gerçek kurgusal Blender örneklerini yeniden üretip üst RGB raporlarını
hazırladıktan sonra dört CLI işlemini test etmek için:

    AURA_PORTRE_EXCERPT_BENCH_ROOT=yerel-fikstur python -m pytest -q \
      core/tests/test_story_portrait_review_sheets_mouth_excerpt.py
