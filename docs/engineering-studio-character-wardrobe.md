# Öykü karakterleri: üç düzenlenebilir kıyafet

Öykü paketi incelenmiş mekân tipine göre ayrı kıyafet geometrisi ekler:
giriş için açık etekli **saha ceketi**, atölye için askılı ve cepli
**atölye önlüğü**, çatı için şeritli ve tokalı **gözlem pelerini**.
Yeni JSON alanı gerekmez. Seçim, üretilen manifesto ve GLB'de de görünür.
Karakterin orijinal paleti ve aksesuarı korunur.

Kıyafetler yalnızca renk farkı değildir: düzenlenebilir kalın kabuklar,
ayrı ek parçalar, mat PBR kumaş ve gerektiğinde metal bağlantı vardır.
Ağırlıklar animasyona göre gövde, leğen kemiği, omuz ve üst bacaklar arasında
dağılır. Blender'da ağı düzenleyebilirsin; GLB'de aynı iskelet ve mevcut üç
klip taşınır. Bu gerçek kumaş fiziği veya çarpışma çözümü değildir. Özellikle
uç pozlarda kıyafet ve model yüzeyleri birbirine girebilir.

## Tekil önizleme

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/create_deformable_character_blender.py -- --output onluk --portrait oval --wardrobe atolye-onlugu --render
```

Bayrak verilmezse önceki tekil örnek değişmez. Diğer seçenekler
`saha-ceketi` ve `gozlem-pelerini`. Her çıktı için yeni bir klasör kullan.

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_character_wardrobe_blender.py -- ceket/aura-karakter.glb onluk/aura-karakter.glb pelerin/aura-karakter.glb
```

Test aynı gövdedeki üç kıyafetin farklı geometri ürettiğini, kaynak kabuğun
kapalı ve kalın olduğunu, GLB'de kumaş malzemesi ve cilt ağırlıklarının
korunduğunu, yürüyüşte etek ve selamlamada pelerin hareketinin kaydetme ve
GLB içe aktarımından sonra yeniden gerçekleştiğini doğrular.
