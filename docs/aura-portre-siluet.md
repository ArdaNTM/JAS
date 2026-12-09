# AURA: Ortak kadrajda geometrik kontur incelemesi

Aynı kamerada iki portreye baktığında koyu bir saç rengi daha küçük bir
silüet gibi görünebilir. Bu inceleme fotoğrafın parlaklığını tahmin etmez.
Daha önce onayladığın ortak kadraja, iki gerçek Blender ağının üçgenlerini
yeniden yansıtır ve kaplanan alanı işaretler.

- **Baş konturu** seçilen karakterin bağlı yüzünü, saç ve iki kulak ağını
  kapsar. Diğer oyuncular ve sahne nesneleri görüntüye katılmaz.
- **Alttaki yüz ağı** aynı kamerada yalnız yüzün ağ alanını gösterir.
  Saçın altında kalan bölümler bu görünümde de vardır; görünür cilt
  yüzdesi veya saçın yüzü ne kadar kapattığı değildir.
- **Gri** iki sürümün ortak alanı, **kehribar** yalnız önceki sürümün alanı,
  **turkuaz** yalnız sonraki sürümün alanıdır. Piksel sayıları otomatik
  kalite puanı, fiziksel mesafe veya derinlik ölçümü değildir.

## Hazır ortak kadrajdan rapor çıkar

Ortak kadrajın daha önce kaydettiğin izini, aynı iki kaynak paketini ve
onaylı öyküyü ver. Sürüm sırası `--once-paket` ve `--sonra-paket`
argümanlarında ortak kadrajla aynı olmalıdır. Yeni çıktı klasörü hem
paketlerin hem de ortak kadraj klasörünün dışında olmalıdır.

```text
python -B core/scripts/story_portrait_review_sheets.py siluet-uret --cift CIFT_KLASORU --cift-onayi CIFT_SHA --once-paket ONCE --sonra-paket SONRA --oyku OYKU.json --cikti YENI_KLASOR
```

Her altı ortak kadraj için bir baş ve bir yüz katmanı elde edersin.
`siluet-inceleme.html` dosyasını yerelde açabilir veya ortak kadraj makbuzunu ve
siluet raporunu AURA’nın inceleme ekranında ayrı ayrı seçebilirsin.
Klasördeki `aura-portre-siluet.json` dosyası, ortak kadrajın yanı sıra
karakteri, özgün öyküyü ve her iki özgün GLB izini tutar.

Raporla birlikte komutun gösterdiği **siluet raporu izini** kaydet.
Klasörü taşıdıktan sonra tam iz ve onaylı ortak kadrajla Blender açmadan doğrula:

```text
python -B core/scripts/story_portrait_review_sheets.py siluet-dogrula --inceleme RAPOR_KLASORU --rapor-onayi RAPOR_SHA --cift CIFT_KLASORU --cift-onayi CIFT_SHA
```

Doğrulama her görselin kaplama renklerini piksel piksel okuyup sayıları ve
kutu sınırlarını yeniden hesaplar. Dosya değiştirilmiş, başka bir çift
seçilmiş veya alttaki yüz maskesi kendi baş maskesinin dışına çıkmışsa
doğrulama durur. Değişik ışıklı iki önden görünümün geometrik maskesi
birebir aynı olmak zorundadır. Bu çevrimdışı adım Blender ağlarını yeniden
açmaz; makbuz ve kaydedilmiş görüntüleri denetler.

İşlem kaynak paketlere, önce/sonra fotoğraf incelemelerine ve asıl
düzenlenebilir .blend dosyasına yazmaz. Ağ, fiziksel kamera, Blender
kurulumu veya yeni üretim izni gerekmez; yalnız mevcut yerel Blender’ın
sınırlı üçgen izdüşümü kullanılır.
