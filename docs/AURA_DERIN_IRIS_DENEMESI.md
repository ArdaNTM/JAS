# Derin’in ayrık iris ve kornea denemesi

Bu araç daha önce incelenmiş tek Derin modelinden yeni, ayrı bir GLB
üretir. Yeni adayda kahverengi iris yapısı ayrı renk, normal ve pürüz
atlaslarıyla gösterilir. İris ve öndeki kornea aynı ağ malzemesine
yansıma yapmaz: mevcut gözün bağlı yüzleri, iki ayrı malzeme alanına
yerleştirilir. Bu işlem yüzü yeniden modellemez. AURA’nın varsayılan
Derin modeli ve mevcut portre atölyesi değişmez.

## İsteğe bağlı yerel tekrar

- Önceki dosya sabit incelenmiş `karakter.glb` olmalı. Bu komut başka
  bir karakteri, daha eski Derin sürümünü veya rastgele atlasları kabul etmez.
- Göz denemesi için hazırlanmış üç dosyayı (`iris-pigment.png`,
  `iris-relief-normal.png`, `iris-rough-sclera.png`) tek ayrı klasöre
  koy. Dosyaların ismi, boyutu ve içerik izi doğrulanır.
- Kaynaklardan ayrı boş bir çıktı klasörü hazırla. Dosya varsa komut
  üstüne yazmaz.

```text
python -B core/scripts/derive_derin_iris_layered.py --onceki SECILEN_KLASOR/karakter.glb --atlaslar SECILEN_ATLAS_KLASORU --cikti-klasoru AYRI_BOS_KLASOR
```

Sonuç `derin-goz-denemesi.glb` olarak yazılır. 30.561.312 eski ikili
veri baytı olduğu gibi kalır. Yeni çıktı, mevcut 1.060 iris ve 980
kornea üçgenini ayrı malzeme gruplarında taşır. Köşeler, doku
koordinatları, iskelet, mimikler, poz ve diğer yüzeyler değiştirilmez.

Dosyanın kendi kornea malzemesi pasiftir: standart içe aktarmada
gözbebeğini kapatan beyaz bir yüzey oluşturmaz ve ışık kırma iddiası
taşımaz. Kontrollü Godot görsel denemesindeki ayrı yerel gölgelendirici
bu komutla etkinleştirilmez veya GLB’ye yazılmaz.

Sabit Godot 4.7.2 incelemesinde yeni dosya içe alındı. Dokuz ağ,
53 kemik, yedi mimik ve özgün göz üçgenlerinin bağları korundu.
Kontrollü ön ve üç çeyrek karşılaştırmada yapay kırmızı iris görünümü
azaldı; bu, karakterin genel görsel kalite kabulü değildir.
