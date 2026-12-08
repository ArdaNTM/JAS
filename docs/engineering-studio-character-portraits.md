# Öykü karakterleri: üç düzenlenebilir portre

Öykü paketindeki karakterler mevcut iskeleti ve klipleri korur. İncelenmiş
palet, görünüm için başlangıç seçimi yapar: turkuaz → oval, mavi → köşeli,
kil → ince. Üç profil yalnızca renk farkı değildir: çene genişliği, yüz derinliği
ve saç silueti farklıdır. Yanak, burun, kulak ve gözler düzenlenebilir geometri;
saç, cilt, göz ve dudak ayrı yüzey malzemeleri kullanır. Her doğrulanmış
karakter kimliği çene, kafatası, burun, yanak, göz aralığı, kulak ve saçta
yedi bağımsız, sınırlı geometri farkı oluşturur. Aynı kimlik yeniden
üretildiğinde farklar korunur; ad ve biyografi görünüm için tahmin
kaynağı olarak kullanılmaz.

Omuzdaki ilk halka gövdeye bağlı kalır. Sonraki halkalar ağırlığı kademeli
olarak üst kola aktarır; dirsek ve dizlerdeki önceki ağırlıklı bağlantılar
korunur. Blender'da yüzün **Gülümseme** şekil anahtarını ayarlayabilirsin.
GLB'de aynı şekil hedefi vardır; hazır dudak eşleme veya yüz animasyonu klibi yoktur.

## Yerel Blender 4.x örneği

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/create_deformable_character_blender.py -- --output portre-oval --portrait oval --render
```

`--portrait köşeli` ve `--portrait ince` alternatiflerini yeni çıktı klasörleriyle
üret. Portre bayrağını vermeden önceki tekil örnek üretilir. Öykü paketinde bu
tercih mevcut planın paletinden gelir; yeni JSON alanı gerektirmez.

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_character_portrait_blender.py -- portre-oval/aura-karakter.glb portre-koseli/aura-karakter.glb portre-ince/aura-karakter.glb
```

Test, kaynak yüz/saç ağının kapalı olduğunu, üç temel profilde ve öykü paketindeki her kişide ayrı geometri
üretildiğini, kaydedilen Blender dosyasında ve GLB içe aktarımında şekil
anahtarının yüzü gerçekten hareket ettirdiğini ve bir selamlama sırasında
sabit omuz halkalarının sabit kalırken karma ağırlıklı halkaların hareket
ettiğini denetler. Üç profil çizgi film tarzı başlangıç varlığıdır; organik
tarama, fotogerçekçilik, kıyafet simülasyonu, omuz
çarpışma çözümü veya oyuna hazır nihai model değildir.
