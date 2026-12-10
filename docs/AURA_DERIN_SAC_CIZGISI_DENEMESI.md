# Derin’in şakak saç çizgisi: ayrı yerel deneme

Derin’in orijinal sahnesi, saç ağı ve malzemesi varsayılan kalır. Aynı kadrajda
**Şakak geçişi denemesi** seçilince bir tek saç yüzeyinin renk dokusuna,
şakaktaki ince saydam izi azaltan geçici bir doku takılır. Diğer dokular,
yüz ifadeleri, geçmiş, ışık ve iki kamera aynıdır. **Özgün saç** malzemeyi
aynen geri getirir. Dosya, sahne veya kalıcı kayıt yazılmaz.

## Yerel olarak karşılaştır

Daha önce doğrulanan ayrık Derin paketinin ve Godot motorunun kesin izleriyle:

```text
python -B core/scripts/story_actor_review_launch.py --ayrik AYRIK_KLASOR --onay PLAN_SHA --godot YEREL_GODOT --motor-onayi GODOT_SHA --sac-deneme AYRI_KLASOR/derin-sac-cizgisi-denemesi.png
```

Ayrı dosya: 3.887.965 bayt, 2048×2048 RGBA PNG, SHA-256
`2535f2401c7d36535cfad4309e16bc407e52887bf44cf0d87d4518b1dcd514d5`.
Bu dosya depoya konmaz. İnceleme klasörüne yerleştirilmez; başka ad,
değiştirilmiş içerik, eksik veri veya başka bir denemeyle birlikte seçim
reddedilir. Dosya bir ağ, gölgelendirici, eklenti ya da Blender projesi yüklemez.
Bu, üretim yetkisi veya özgün modele uygulama değildir.

## Doğrulamanın sınırı

Blender kaynak saç kartlarına göre sadece şakak çevresindeki düşük alfa
değerleri değişir. Aynı iki karede RGB değişiklikleri saçın önceki görsel
katkısının dışında görülmedi (eşik: 3/255). Godot Compatibility ile önde
1.274 ve üç çeyrekte 2.616 piksel bu eşiği geçti; **Özgün saç** dönüşü ve
iki saç-gizli karşılaştırma piksel piksel aynı. Ayrı sanat renderında yoğun
saç çizgisini daha çok değiştiren güçlü seçenek alınmadı.
Bu yerel iyileştirme, tüm portrede gerçekçilik veya Windows onayı değildir.

`core/tests/verify_story_actor_review_controls_native.py` mevcut yerel
motor ve ayrık paket seçeneklerine ek olarak aynı `--sac-deneme` dosyasını
alır. İki bağımsız motor açılışı, varsayılan özgün görünüm, poz/iskelet
koruması ve yanlış dosya reddi doğrulanır. Ayrı grafik tanığı gerçek
inceleme kontrollerinde aynı çifti, doku kapalı ve geri alınmış hâlleriyle
yazar; çalıştırmak için yalnız yalıtılmış test klasöründe kullanılır.
