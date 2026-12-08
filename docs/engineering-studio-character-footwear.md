# Öykü karakterleri: üç eklemli ayakkabı

Saha ceketi için bağcıklı yürüyüş botu, atölye önlüğü için burun takviyeli
atölye ayakkabısı ve gözlem pelerini için bileği daha yüksek yağmur çizmesi
üretilir. Bunlar aynı ağın farklı renkleri değildir. Ayrı taban, yivler, saya
ve modele göre dikiş, bağcık veya burun takviyesi vardır. Sol ve sağ burun
profilleri birbirinin anatomik aynasıdır. Kauçuk taban ve saya farklı
PBR yüzeyleri kullanır; üçüncü taraf tarama ya da doku gerekmez.

Bileğe yakın saya noktaları alt bacak ve ayak kemikleri arasında ağırlıklıdır.
Taban ayak kemiğini izler. Mevcut **Adım** klibine iki ayağın yürüyüşteki
dönüşü eklenir; iskeletin kemik sayısı ve klip adları değişmez. Kumaş/ayakkabı
fiziği, zemin teması veya otomatik ayak sabitleme yoktur. Bazı pantolon
yüzeyleri, özellikle uç pozlarda, ayakkabının içine girebilir.

## Tekil önizleme

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/create_deformable_character_blender.py -- --output bot --footwear yuruyus-botu --portrait oval --render
```

Diğer seçenekler `atolye-ayakkabisi` ve `yagmur-cizmesi`. Bayrak verilmezse
önceki tekil örnek korunur. Öykü paketinde bu seçim mevcut kıyafetin türünden
gelir; yeni JSON alanı gerektirmez. Üretilen manifestin karakter satırında
`footwear`, GLB parça bilgilerinde ayakkabı türü ve tarafı görünür.

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_character_footwear_blender.py -- bot/aura-karakter.glb at/aura-karakter.glb cizme/aura-karakter.glb
```

Test, kaynak ağların kapalı ve hacimli olduğunu; taban malzemesi ve
ağırlıklarının GLB'de korunduğunu; kayıt ve içe aktarma sonrası ayak
dönüşünde tabanın bilek çevresinden daha fazla hareket ettiğini doğrular.
