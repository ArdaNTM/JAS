# Öykü karakterleri: eklemli eller

İsteğe bağlı beş parmaklı eller karaktere 20 yeni düzenlenebilir kemik ekler.
Avuç, bilek ve beş parmak her el için kesintisiz, kapalı bir ağ oluşturur.
Bilek, avuç ve parmak eklemlerindeki yumuşak geçişler normalize edilmiş
iskelet ağırlıklarıyla çalışır. Mevcut üç klibe, sağ elin kapanıp yeniden
açıldığı **Kavrama** klibi eklenir. Sol elin iskeleti de düzenlenebilir;
örnek klip sol eli hareket ettirmez.

Tekil karakter üretimi:

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/create_deformable_character_blender.py -- --output eklemli-karakter --portrait oval --articulated-hands
```

Onaylanmış öykü planıyla toplu üretim:

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/build_story_game_assets_blender.py -- --brief onayli-plan.json --output eklemli-oyku --articulated-hands
```

Bayrak verilmezse önceki 16 kemikli rig ve üç klip aynen kalır.
Eklemli çıktı 36 kemik ve dört klip taşır; yakınlaştırıp Blender'da
kemikleri veya ağı düzenleyebilirsin. Öykü paketinde bu seçenek manifestte
`articulated_hands: true` olarak, GLB'de her elin tarafı ve parmak sayısı
ayrı alanlarda görünür. Stilize eller insan taraması değildir.
Kavranan nesneyle fizik, otomatik tutuş, parmak eklemi sınırları ya da
el/beden temas çözümü yoktur. Bazı pozlarda yüzeyler kesişebilir.

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_character_hands_blender.py -- eklemli-karakter/aura-karakter.glb
```

Doğrulama, kaynak ağın kapalı ve bağlantılı olduğunu, GLB'nin iskelet
ağırlıklarını koruduğunu ve yeniden içe alınan klipte beş sağ parmağın da
gerçekten hareket edip eski pozuna döndüğünü ölçer. Sabit avuç noktalarını
ve sol eli de karşılaştırır.
