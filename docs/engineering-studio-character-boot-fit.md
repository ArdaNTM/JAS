# Öykü karakterleri: pantolon ve bot ağzı uyumu

Önceki botlarda alt pantolon ayağın üzerine kadar inebiliyor ve ayakkabı
sayanın kenarından çıkabiliyordu. Üç ayakkabı modelinde de artık açık bir
bilek koncu ve ayrı bir ağız şeridi var. Alt pantolon botun ağzına doğru
kademeli daralıyor ve içeride bitiyor. Bot ağzı ve pantolonun son halkaları
aynı bacak kemiğini izler; saya ve taban önceki ayak dönüşünü korur.

Seçmek için mevcut `--footwear` seçeneğini kullan. Ayakkabı seçilmeyen
tekil örnek değişmez. Öyküde kıyafete bağlı ayakkabı seçimi değişmez. Modeller
düzenlenebilir ve kapalı ayrı ağ parçaları olarak korunur.

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_character_boot_fit_blender.py -- bot/aura-karakter.glb at/aura-karakter.glb cizme/aura-karakter.glb
```

Test, kaynak Blender dosyasında ve GLB içe aktarımında **Adım** klibinin
dokuz pozunda her iki bot ağzını inceler. Gerçek deforme pantolon ağını beş
yatay kesitte ölçer; pantolonun bot açıklığının içinde kaldığını ve en az
3 mm pay olduğunu kontrol eder. Bu ölçüm, test edilen bölgede ve pozlarda
geçerlidir. Tüm giysiyi kapsayan çarpışma çözümü, fizik simülasyonu, özel
animasyonlar veya yer teması sağlamaz.
