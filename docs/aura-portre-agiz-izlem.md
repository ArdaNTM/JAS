# Portre Atölyesi: aynı başlangıçtan iki revizyonu izleme

Örneğin İpek'in aynı E biçimindeki dudak işareti için iki ayrı düzenlemeyi
gözden geçiriyorsan, önceki ve yeni adayın aynı başlangıca karşı nasıl
göründüğünü ayrı ayrı sayabilirsin. Bu araç ardışık **A→B ve B→C**
teslimlerini karıştırmaz; iki ayrı **A→B ve A→C** incelemesi ister.

## İki onaylı incelemeyi seç

Her aday için önce [ağız inceleme işaretlerini](aura-portre-agiz-isaretleri.md)
hazırla. İkisinde de aynı başlangıç GLB'si, kurgusal oyuncu, öykü, ağız
odağı, native nötr ve seçilen biçim kareleri, noktalar ve konu etiketleri
gerekir. İşaretlerin liste sırası farklı olabilir. Araç yeniden ölçekleme
ya da kaydırma yapmaz, iki farklı başlangıcı tek ölçüymüş gibi göstermez.

Sahibi kaynak bağını zaten doğrulamış iki incelemeyi tam SHA-256 izleriyle
birlikte açıkça seçer. Her bir incelemenin bağlı olduğu tam RGB makbuzu
ayrıca gerekir; büyük RGB levhalarının kendisi, tam portre ve model gerekmez.

    python core/scripts/story_portrait_review_sheets.py agiz-izlem-uret \
      --onceki-isaretler onceki-aday-isaretleri --onceki-onayi ONCEKI_ISARET_SHA256 \
      --onceki-rgb-makbuzu onceki-aday-rgb/aura-portre-agiz-rgb.json \
      --yeni-isaretler yeni-aday-isaretleri --yeni-onayi YENI_ISARET_SHA256 \
      --yeni-rgb-makbuzu yeni-aday-rgb/aura-portre-agiz-rgb.json \
      --cikti yeni-izlem

Yazdırılan SHA-256 izini sakla. Yerel agiz-izlem.html dosyasında her işaretin
merkezi ve 9×9 çevresi görünür. Nesneler veya görüntüler kopyalanmaz;
yalnız bir JSON makbuzu ve betiksiz yerel HTML sayfası üretilir.

    python core/scripts/story_portrait_review_sheets.py agiz-izlem-dogrula \
      --onceki-isaretler onceki-aday-isaretleri --onceki-onayi ONCEKI_ISARET_SHA256 \
      --onceki-rgb-makbuzu onceki-aday-rgb/aura-portre-agiz-rgb.json \
      --yeni-isaretler yeni-aday-isaretleri --yeni-onayi YENI_ISARET_SHA256 \
      --yeni-rgb-makbuzu yeni-aday-rgb/aura-portre-agiz-rgb.json \
      --izlem tasinan-izlem --makbuz-onayi IZLEM_SHA256

Bu denetim iki seçili inceleme ve tam RGB makbuzuyla piksel sayımını
yeniden üretir. Tam Blender kaynaklarını yeniden açtığını ya da kaynak
doğrulamasını kendi başına tamamladığını iddia etmez. Gerekirse iki
incelemenin her biri için ayrı agiz-isaret-kaynak işlemini kullan.

## Sayıları yorumla

- Her noktada önceki ve yeni adayın **aynı A başlangıcına farkı** ve ayrıca
  iki adayın **birbiriyle farkı** ayrı gösterilir.
- Nötre göre ölçüm, her adayın kendi nötr→biçim değişimini ortak
  başlangıçtaki nötr→biçim değişimiyle karşılaştırır.
- 81 pikselin her biri iki ayrı RGB fark büyüklüğüyle ölçülür. Yeni adayın
  başlangıca farkı en az üç kod azalmışsa o piksel “yaklaştı”; en az üç
  kod artmışsa “uzaklaştı”; aksi halde “eşik içinde” sayılır.
- Yaklaşmak otomatik olarak daha iyi, uzaklaşmak hata demek değildir.
  Görüntü kodları malzeme, gölge ve örtülmeden etkilenir. Bu araç geometri,
  doğal ses, ifade kalitesi, fiziksel görünüş ve üretim onayı vermez.
