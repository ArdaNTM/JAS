# Portre Atölyesi: küçük, kaynaklı inceleme işaretleri

Birden fazla ağız biçimindeki belirli noktaları çalışma arkadaşına
göstermek için tam portre, bütün yakın plan veya düzenlenebilir 3B dosya
gerekmez. Önce hangi noktaların ve hangi biçimlerin gösterileceğini
seç; yerel paket her işaret için dört gerçek 9×9 piksel örneğini taşır.

## Noktaları seç

Önce onaylı [RGB ağız raporunu](aura-portre-agiz-rgb.md) üret. Konumlar
onaylı **ağız odağına** göre sıfırdan başlar; sağa ve aşağı artar.
Tam kare koordinatlarını agiz-kesit-konum ile de doğrulayabilirsin.
Her noktanın dört piksellik çevresi ağız odağının içinde kalmalı.

Aşağıdaki gibi bir seçim JSON'u oluştur (örnekteki RGB izinin yerine
kendi onaylı rapor izini yaz):

    {
      "surum": 1,
      "karakter": "ipek",
      "rgb_sha256": "RGB_RAPORUNUN_64_HEX_SHA256_IZI",
      "isaretler": [
        {"bicim": "a", "konu": "kenar", "konum": [37, 32]},
        {"bicim": "e", "konu": "malzeme", "konum": [25, 33]},
        {"bicim": "m", "konu": "kapanis", "konum": [67, 31]}
      ]
    }

Bir ila altı işaret, yalnız dinlen, a, e, m; konu olarak kenar, kapanis,
golge, malzeme veya genel kabul edilir. Konu seçimi bir teşhis değildir.
Serbest not, dosya yolu, URL veya başka bir kare/oyuncu eklenemez.
Aynı biçimde aynı nokta yinelenemez. Onaylamadan önce seçim dosyasının
tam SHA-256 izini sakla.

    python core/scripts/story_portrait_review_sheets.py agiz-isaret-uret \
      --secim onayli-secim.json --secim-onayi SECIM_SHA256 \
      --rgb onayli-rgb --rgb-onayi RGB_SHA256 \
      --agiz onayli-agiz --agiz-onayi AGIZ_SHA256 \
      --cift onayli-cift --cift-onayi CIFT_SHA256 \
      --once-paket eski-paket --sonra-paket yeni-paket --oyku onayli-oyku.json \
      --cikti yeni-isaretler

## Yerel paketi paylaşmadan önce incele

agiz-isaretleri.html, her noktayı tam Blender koordinatıyla ve sonra /
önce RGB ölçümleriyle gösterir. Levhada üst sıra önceki ve sonraki nötr,
alt sıra önceki ve sonraki seçilen biçim örnekleridir. Dört örnek aynı
konumu taşır. Noktanın kendi fark kodu ve 81 piksellik çevrenin sayımı
birlikte görünür. Paket, tam kaynak kareyi ya da özgün seçim dosyasını
kopyalamaz. Görüntü pikselleri yine seçili bölgenin görünüşünü taşır.
Bu araç ileti göndermez, dosya yüklemez ve yeni erişim tanımaz.

Alıcı yalnız paketin içindeki örnekleri çevrimdışı yeniden sayabilir.
Bu, tam Blender kaynaklarının alıcı tarafından doğrulandığı anlamına gelmez:

    python core/scripts/story_portrait_review_sheets.py agiz-isaret-dogrula \
      --isaretler gelen-isaretler --makbuz-onayi ISARET_SHA256

Sahibi, aynı işaretleri, seçimin tam özgün dosyasını ve onaylı kaynakları
kullanarak birebir doğrulayabilir:

    python core/scripts/story_portrait_review_sheets.py agiz-isaret-kaynak \
      --isaretler gelen-isaretler --makbuz-onayi ISARET_SHA256 \
      --secim onayli-secim.json --secim-onayi SECIM_SHA256 \
      --rgb onayli-rgb --rgb-onayi RGB_SHA256 \
      --agiz onayli-agiz --agiz-onayi AGIZ_SHA256 \
      --cift onayli-cift --cift-onayi CIFT_SHA256 \
      --once-paket eski-paket --sonra-paket yeni-paket --oyku onayli-oyku.json

En çok altı adet 20×20 sabit ve meta verisiz RGB PNG, makbuz ve betiksiz
yerel sayfa. Geometrik hareket, kişisel kimlik, algısal renk veya
konuşma kalitesi ölçmez. Tarayıcı ekranı, ağ veya Blender başlatılmaz;
kareler daha önce Blender'da üretilmiş ve onaylanmıştır.
