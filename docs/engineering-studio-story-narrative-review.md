# Öykü metninden onaylı 3B pakete

Bu akış, etiketlenmiş Türkçe öykü paragraflarını 3B üretim planına çevirir. Konu, rol,
amaç ve mekânın öyküdeki işlevi kendi cümlelerinle yazılabilir. Program etiketlenmemiş
bir öyküden karakter veya ölçü çıkarmaz; hatalı girdide örnek plana geçmez. İnternet ve
model gerektirmez. Üretim için yerel Blender 4.x gerekir.

## Yeni bir paket oluştur

Depo kökünden çalıştır:

```sh
python core/scripts/story_narrative_review.py taslak --oyku core/tests/fixtures/kayip-renkler.txt --plan kendi-planim.json
python core/scripts/story_narrative_review.py goster --plan kendi-planim.json
python core/scripts/story_narrative_review.py uret --plan kendi-planim.json --onay INCELEDIGIN_SHA256 --cikti kendi-uc-boyutlu-paketim
```

İkinci komut planın tamamını ve onay izini gösterir. İstersen JSON'u elle düzenle,
ardından ikinci komutu tekrar çalıştır. Üçüncü komuta yalnızca incelediğin sürümün
64 haneli izini ver. Dosya bir boşluk kadar bile değişmişse eski iz kabul edilmez.
Taslak ile çıktı mevcut dosyaların üzerine yazmaz. Başarısız Blender çalışması
eksik bir çıktı klasörü bırakabilir; onu tamamlanmış paket olarak kullanma.
Tamamlanan paketteki manifest, plan izini ve her `.blend` / `.glb` dosyasının izini taşır.

## Metin biçimi

Boş satırları bölümleri ayırmak için kullan. İlk bölüm `Öykü:` ve `Konu:` içermeli.
Her mekân bölümü `Mekân:`, `Tür:`, `Öyküde:`; her karakter bölümü `Karakter:`,
`Rol:`, `Amaç:`, `Mekân:`, `Renk:`, `Eşya:`, `Boy:`, `Omuz:` ve `Kol:`
içermeli. Karakterin mekân adı tanımdakiyle birebir aynı olmalı. Bir pakette en çok
10 karakter, 3 mekân ve 32 KiB girdi kullanılabilir. Ölçüler santimetre (örnek:
`176 cm`, `25,5 cm`). Boy 80–240, omuz 18–33, kol 26–42 cm aralığında olmalı.

* Tür: giriş, atölye, çatı.
* Renk: turkuaz, mavi, kil.
* Eşya: saha tableti, telsiz sırt çantası, tohum çantası, arşiv kutusu, akustik
  kulaklık, taşıma kutusu, kayıt makinesi, el feneri, saha defteri, düzenleme aletliği.

Öyküye ait ayrıntılar manifestte korunur; `Tür`, `Renk`, `Eşya` ve ölçüler
mevcut düzenlenebilir 3B şablonları belirler. Bu, serbest anlatımdan yeni organik
geometri, hazır oyun seviyesi, ses komutu veya bitmiş görsel kalite sunmaz.

## Doğrulama

```sh
python -m unittest discover -s core/tests -p test_story_narrative_review.py -v
```

Blender bulunduğunda test, örnekteki iki yeni karakter ve iki yeni mekân için
dört `.blend` ve dört `.glb` üretir; dosya izleri, iskelet, klipler ve karakterin
mekâna bağlandığı başlangıç noktası dosyalardan kontrol edilir.

## Üretilen paketi AURA’da incele

**Diğer paneller → Görüntü stüdyosu → Öykü paketi incelemesi** bölümünde önce üretim klasöründeki `manifest.json` dosyasını seç. Karakterleri mekâna göre süzebilir ve mekânın öyküdeki görevini okuyabilirsin. Ardından aynı klasörden incelemek istediğin `.blend` ve `.glb` dosyalarını seçip **Seçili dosyaları yerelde doğrula** düğmesine bas. Eksik dosyalar, yinelenen seçimler ve bozulmuş içerik ayrı ayrı gösterilir. GLB’nin içindeki karakter iskeleti veya mekân başlangıç işaretleri ayrıca bildirimin kimlikleriyle karşılaştırılır.

İnceleme dosyaları çalıştırmaz veya ağa göndermez. Özet yalnızca değişmez dosya adları, sonuçlar ve bildirilen öykü taslağı özetini içerir; karakter metinlerini içermez. Bu bir dosya ve bağlantı kontrolüdür, oyun motoruna aktarma ya da kaynağın kimliğini kanıtlama testi değildir. Kullanıcı bu ekranı kapattığında seçilen dosyalar ve sonuçlar bellekte tutulmaz.
