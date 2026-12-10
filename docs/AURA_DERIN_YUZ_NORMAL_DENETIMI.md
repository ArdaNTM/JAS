# Derin’in yüz kabartısı adayını yerelde denetleme

Bu araç **önceden doğrulanmış tek Derin cilt GLB’sini** bir yeni normal
haritası denemesiyle karşılaştırır. Blender veya Godot açmaz, dosya yazmaz,
modeli AURA’ya eklemez ve yeni üretim yetkisi vermez. Normal haritası,
yüzeyin ışığa verdiği tepkiyi değiştirir; kemikleri, mimikleri veya yüz
silüetini yeniden şekillendirmez.

İki GLB de sabit `karakter.glb` adını taşımalı ve ayrı klasörlerde olmalı.
Adayın ayrı kaydettiğin tam SHA-256 izini kendin seç:

```text
python -B core/scripts/story_actor_derin_normal_relief.py --onceki ESKI_KLASOR/karakter.glb --aday ADAY_KLASOR/karakter.glb --aday-izi ADAY_SHA256
```

Denetlenen farklar:

- Önceki ikili model verisinin tamamı aynıdır. Sonda yalnız yeni bir
  gömülü 1.024 × 1.024 normal PNG ve gerekirse en çok üç sıfır hizalama
  baytı vardır. Yeni doku dış dosya, uzantı veya farklı örnekleme açmaz.
- Yalnız opak Derin ten malzemesinin normal haritası seçimi değişir.
  Normal gücü, renk, pürüz, yüzey, iskelet, yedi mimik ve eski dokular
  korunur. Başka malzeme veya ağ değişikliği denemeyi reddettirir.
- İki harita açılıp gerçek renk kanal farkları sayılır. Dört ve üstü
  fark olan pikseller için değişen noktaların, önceki tenin gerçek UV
  üçgenlerinin içine düşüp düşmediği ayrıca sayılır. Bu sayı ekranda
  görünen alanı, yüz ifadesini veya gerçekçiliği ölçmez.

Bu denetimi geçen harita da önce aynı kamera, poz ve ışıkla alınmış
Blender/Godot görüntüleriyle ayrı ayrı değerlendirilmeli. Raporun
`gorsel_kabul` değeri her zaman `false`: teknik olarak temiz bir
adayın tam portrede belirgin bir kazanım getirmemesi mümkündür.
