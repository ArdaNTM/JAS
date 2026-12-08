# Öykü karakterleri: üç dikimli iş pantolonu

Öykü paketinde pantolon artık düz bir silindir değil. Saha, atölye ve
yağmur kıyafetlerinde uyluk, diz, baldır ve paça çizgisi farklıdır.
Dizin ön hacmi ve arka kırışıklıklar gerçek geometri; yan dikiş,
diz takviyesi ve ana dokuma aynı sürekli ağın ayrı yüzeyleridir.
Blender'da bu yüzeyleri ve malzemeleri düzenleyebilirsin. Dokuma, takviye
ve dikiş mat malzemelerdir; harici doku veya yükleme gerektirmez.

Diz çevresindeki ağırlıklar uyluk ve baldır kemikleri arasında dağılır.
Önceki bot açıklığının içinde kalan paça değiştirilmedi. Bu üretim,
önceki üç ayakkabı biçimine bağlı öykü karakterlerinde ve ayakkabıyla
üretilen tek karakterde kullanılır. Ayakkabı seçilmemiş düz prototip
ve kliplerin ana kareleri aynen kalır.

## Doğrulama

Onaylı örnek öyküyü `story_narrative_review.py` ile üret, ardından:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_trousers_blender.py -- kendi-sahnem pantolon-kareleri
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_character_boot_fit_blender.py -- kendi-sahnem/karakter-*.glb
    python -B core/scripts/story_godot_export.py --paket kendi-sahnem --cikti kendi-godot
    godot --headless --path kendi-godot --script /tam/yol/verify_story_trousers_godot.gd

Kaynak ağdaki kapalılık, dikiş ve takviye malzemeleri, dizin gerçekte
yer değiştirmesi ve yeniden açılan GLB ayrı ayrı kontrol edilir.
Godot kontrolü üç kıyafet stilini, ayrı kumaş yüzeylerini, aktarılan
ağırlıkları ve oynatılan adım klibini ölçer. PNG'ler sabit kamerayla
nötr poz ve bir adım anını gösterir. Bu, özgün stilize oyun varlığıdır;
kumaş fiziği veya fotogerçekçi tarama değildir.
