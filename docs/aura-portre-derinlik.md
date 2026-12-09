# AURA: Konturu değişmeden kalan yüz biçimini incele

Bir yanak öne çıktığında, portreye önden baktığın zaman dış kontur aynı
kalabilir. Derinlik incelemesi, onayladığın aynı kamera ve ölçekte seçilen
karakterin gerçek yüz ağına giden her ışının ilk kesişimini karşılaştırır.
Görüntü rengi veya parlaklığı kullanılmaz. Saç ve sahne nesneleri ölçüme
katılmaz; yüzün saç altında kalan bölümleri ölçülebilir.

## Aynı onaylı portre çiftinden rapor oluştur

Önce ve sonra kaynakları ile aynı onaylı öyküyü ver. Klasör sırası
kaydettiğin ortak kadrajla birebir aynı olmalıdır. Yeni hedefi kaynak
paketlerin ve ortak kadrajın dışında seç.

```text
python -B core/scripts/story_portrait_review_sheets.py derinlik-uret --cift CIFT_KLASORU --cift-onayi CIFT_SHA --once-paket ONCE --sonra-paket SONRA --oyku OYKU.json --cikti YENI_KLASOR
```

Her açının renkli katmanını ve sayıları `derinlik-inceleme.html` içinde aç.
Kırmızı tonlar kameraya yaklaşan, mavi tonlar uzaklaşan örneklerdir.
Gri örnekler eşik içinde, sarı ve mor yalnız bir sürümde yüzle kesişen
ışınlardır. Koyu ton farkın daha büyük olduğunu gösterir.

Değerler **0,1 mm** adımında bildirilir; **0,3 mm altında** kalan mutlak
değerler gürültüye karşı ayrı bir eşik içinde sayılır. Ortanca değeri
okurken işareti unutma: pozitif kamera yönüne, negatif kamera yönünün
tersine. En büyük uzaklaşma, eksi işaretli sayı yerine büyüklüğüyle verilir.

## Taşınan çıktının sayısal kanıtını doğrula

Klasördeki altı PNG, altı işaretli sayı tablosu, HTML ve JSON raporunu
birlikte sakla. Komutun verdiği rapor izini daha sonra kullan:

```text
python -B core/scripts/story_portrait_review_sheets.py derinlik-dogrula --inceleme RAPOR_KLASORU --rapor-onayi RAPOR_SHA --cift CIFT_KLASORU --cift-onayi CIFT_SHA
```

Çevrimdışı doğrulama, aynı öykü, karakter, iki özgün GLB ve ortak kadraja
olan bağı denetler. Her tablodan bütün sayıları ve renk sınıflarını tekrar
hesaplayıp raporla karşılaştırır. Işık dışında aynı olan iki ön kadranın
tablosu da birebir aynıdır. Başka bir sürüm, değişen bir görüntü veya
yeniden yazılmış sayılar kabul edilmez. Doğrulama Blender’ı açmaz.

### Sınırları

Derinlik farkı, **aynı kamera ışını üzerindeki ilk iki kesişim** arasındaki
mesafedir. Aynı köşenin yer değiştirmesi, yüz tanıma veya fiziksel
kameradan ölçüm değildir. Yanyüzde ışın farklı üçgene geçebileceği için,
ölçülen fark tek bir köşe hareketinden daha büyük olabilir.
Genel portre kalitesini ya da insan görünümünü puanlamaz. Kurulu yerel
Blender’ı kullanır; kaynak paketleri yeniden yazmaz, ağ kullanmaz,
fiziksel kamera veya model indirme işlemi başlatmaz.
