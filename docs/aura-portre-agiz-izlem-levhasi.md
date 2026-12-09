# Portre Atölyesi: iki revizyonun 12 kat piksel levhası

Bir noktanın 81 örneğinde değişimi saymak kadar önemli bir soru var:
**Fark tam olarak nereye yayıldı?** Bu denetim, aynı başlangıçtan çıkan
[A→B ve A→C izlemine](aura-portre-agiz-izlem.md) bağlanan küçük
işaretlerde farkın konumunu gösterir. Geniş yüz görünümü, görüntü
dışındaki bölge ve düzenlenebilir 3B dosyalar dahil edilmez.

## Üret

Önce iki kaynağı aynı başlangıç ve aynı işaretlerle doğrulayarak
agiz-izlem-uret makbuzunu al. Levha onun tam izini ve önceki/yeni
işaret paketlerinin izlerini kullanır.

    python core/scripts/story_portrait_review_sheets.py agiz-izlem-levha-uret \
      --onceki-isaretler onceki-aday-isaretleri --onceki-onayi ONCEKI_ISARET_SHA256 \
      --onceki-rgb-makbuzu onceki-aday-rgb/aura-portre-agiz-rgb.json \
      --yeni-isaretler yeni-aday-isaretleri --yeni-onayi YENI_ISARET_SHA256 \
      --yeni-rgb-makbuzu yeni-aday-rgb/aura-portre-agiz-rgb.json \
      --izlem onayli-izlem --izlem-onayi IZLEM_SHA256 --cikti yeni-levhalar

## Levhayı oku

Her işaret aynı gerçek 9×9 Blender örneğini kullanır; her piksel
12×12 tıpatıp aynı kare olarak çoğaltılır. Bu işlem görüntüyü
keskinleştirmez ve yeni ayrıntı uydurmaz.

1. Üst: Önceki B ve yeni C adayının gerçek seçilen biçim örnekleri.
2. Orta: B ve C arasında ham ve nötre göre RGB fark büyüklüğü.
3. Alt: Ortak A başlangıcına uzaklığın işaretli ham ve nötre göre
   değişimi. Negatif sayı yaklaşma, pozitif sayı uzaklaşma,
   mutlak değeri üç kodun altı eşik içi anlamına gelir.

Daha koyu ya da daha canlı renkler farkın kod aralığını gösterir;
geometrik hata, ifade kalitesi, algısal renk veya “düzeldi” kararı
değildir. Her atlasın yanında ham, nötre göre, ham yön ve nötre
göre yön sıralı 81×4 işaretli 16 bit tam sayı dosyası bulunur.
Pozitif büyüklükler, renk alanı kodlarından hesaplanır; yön farkları
ortak A’ya göre tanımlıdır.

## Doğrula ve tek noktayı bul

Yukarıdaki iki güvenilen kaynak işaret ve üst izlem seçeneklerini koru,
agiz-izlem-levha-dogrula komutunda --cikti yerine
--levhalar tasinan-levhalar --levha-onayi LEVHA_SHA256 ver.
Araç bütün levhaları ve tam kodları yeniden üretip karşılaştırır.

Aynı seçeneklerle agiz-izlem-levha-nokta, ek olarak
--isaret 1 --x 4 --y 4 alır. 9×9 örneğin sol üstü (0,0), merkezi
(4,4)'tür. Çıktı kaynak tam kare koordinatını ve dört hassas kodu verir.
12 kat görüntünün fiziksel ekran pikselleri komuta girilmez.

Ortaya en fazla altı adet 224×340 sabit kodlu ve meta verisiz PNG,
altı adet 648 baytlık sayısal kanıt, makbuz ve betiksiz yerel sayfa
çıkar. Açılışta Blender, kamera, mikrofon, ağ, bir sağlayıcı veya
yeni erişim kullanılmaz; sahneler ve önceki raporlar değiştirilmez.
