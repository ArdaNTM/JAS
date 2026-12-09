# AURA: Aynı portreyi ortak kadrajla karşılaştır

İki bağımsız AURA portre incelemesindeki “Önden” etiketi aynı açıya işaret
eder fakat iki ayrı kameranın hedefi ve portre ölçeği kendiliğinden aynı
değildir. Çeneyi genişlettiğinde kadraj otomatik daralırsa, bir değişiklik
dosyada var olduğu hâlde görüntüde kaybolabilir.

**Ortak kadraj** önce aynı özgün öyküdeki aynı karakterin iki onaylı
sürümünü okur. Baş, saç ve iki kulağın ortak sınırını Blender’da ölçer; iki
sürüme tek hedef, tek ortografik ölçek, aynı altı kamera ve her açı için
aynı ışıkları uygular. Bir sürümü diğerine benzetmek için hiçbir ağı
ölçeklemez, kaydırmaz, döndürmez veya yeniden yazmaz.

## Bir çift hazırla

İki ayrı paket klasörüyle üretimde sakladığın **özgün bildirim izlerini**
ver. İkisi için de aynı onaylı öykü dosyasını seç. Örnekteki `ipek` yerine
paketten bir karakter kimliği kullan. Çıktı henüz bulunmayan, her iki
kaynak klasörünün dışında bir yer olmalı.

```text
python -B core/scripts/story_portrait_review_sheets.py cift-uret --once-paket ONCE --once-bildirim-onayi ONCE_SHA --sonra-paket SONRA --sonra-bildirim-onayi SONRA_SHA --karakter ipek --oyku OYKU.json --cikti YENI_KLASOR
```

Her sürümün `portre-inceleme.html` dosyası, altı PNG karesi, levhası ve
tek-portre makbuzu sırasıyla `once/` ve `sonra/` altında kalır. İkisini
birlikte taşırken üstteki `aura-portre-cifti.json` dosyasını da sakla. Yerel
Blender iki özgün sahnedeki gerçek ortak kamera ve ışık konumlarını eşit
ölçmeden üst makbuz oluşturulmaz.

## Taşınan çıktıyı doğrula

Üretimin sonunda gösterilen **ortak portre kadrajı makbuzu izini** sakla:

```text
python -B core/scripts/story_portrait_review_sheets.py cift-dogrula --inceleme CIFT_KLASORU --makbuz-onayi CIFT_SHA
```

Bu adım Blender açmaz. Her iki alt makbuzun ve piksel dosyalarının
onayla aynı olduğunu, kadraj ölçümünün beklenen kameralarla uyumunu ve
sürümlerin aynı onaylı oyuncuya bağlı olduğunu denetler. Önce ve sonra
klasörleri yer değiştirirse, alt makbuzlardan biri eksikse veya bir
görsel değiştirilirse doğrulama durur. Standart tek-portre `dogrula`
komutu ayrı ayrı kullanılmaya devam eder.

## Ölçü neyi kanıtlamaz?

Aynı GLB, aynı kaynak paket, farklı öykü/karakter, aşırı baş ölçüsü veya
farklı yerel iskelet yerleşimi otomatik hizalanmaz. Ufak renk yuvarlama
farkı ve PNG başlık değişikliği görünür portre farkı sayılmaz. Üst makbuz
bir kalite puanı vermez, ağı düzeltmez ve bir gerçek kişinin yüzünü
doğrulamaz. Çıktılar düzenleme geri bildirimi içindir; asıl Blender
dosyaları değişmez. Fiziksel kamera, ağ, servis, kurulum yoktur.
