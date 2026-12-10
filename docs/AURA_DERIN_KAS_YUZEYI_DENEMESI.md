# Derin’in kaş yüzeyi: ayrı yerel deneme

Derin’in özgün kaşları varsayılan. Önden ve üç çeyrek açıda tek bir
kadraja, ışığa ve ifadeye bakarak özgün ince yayı ve ayrı yüzey düzeltmesini
karşılaştır. Bu düzenleme başka bir karakter üretmez; aynı Derin’in gözleri,
cildi, saçları, kıyafeti, iskeleti ve temel yüz mimikleri aynı kalır.

- Özgün giriş: `karakter.glb`, SHA-256 `de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc`.
- Yalnız ayrı yerel seçim: `derin-kas-yuzeyi-denemesi.glb`, 30.608.216 bayt, SHA-256 `acd8fdd682004b7e237d2bed421b348c3c808666678d74efba44120ac80730a0`.
- Blender kaynağında aynı 14 nesne, 19 gömülü doku ve kaşın beş yerel mimik
  hedefi korundu. Yalnız 124 kaş köşesinin konumu, normali ve teğeti
  düzenlendi. En büyük hareket yaklaşık 1,20 mm; incelenen 24 pozda cilt
  altında kalan örnekler azaldı.
- Gerçek Blender ve Godot görüntülerinde aynı ışık ve kadrajda kıl
  görünümü daha dolgun ve uç geçişi yumuşak. Kaş iki görüntüden de
  gizlendiğinde altı denetim çiftinde bütün pikseller eşleşti. Bu, bütün
  yüzün gerçekçiliği veya kullanıcı görsel kabulü anlamına gelmez.

Özgün üç dosyalı ayrık portre paketini değiştirmeden açmak için
`story_actor_review_launch.py` komutuna `--kas-deneme` ve bu sabit adlı
GLB’nin paket **dışındaki** mutlak yolunu ekle. Önizleme ilk olarak özgün
kaşları gösterir. “Yerel Derin kaş yüzeyi” listesinden denemeye ve sonra
özgün kaşlara dönebilirsin. Aynı çalıştırmada başka bir deneme seçilemez;
dosyanın adı, boyutu veya izi değişmişse açılmaz. Bu yerel seçim portreyi
kaydetmez, başka bir model yüklemez ve üretim izni vermez.

Otomatik doğrulama için aynı dosya `verify_story_actor_review_controls_native.py`
komutuna `--kas-deneme` ile verilebilir. Denetim, iki gerçek kamera, beş kaş
mimiği, ana yüz mimiği ve poz geçmişi korunarak özgün ağa geri dönüldüğünü
ve bozuk seçimlerin hem başlatıcı hem Godot tarafından reddedildiğini sınar.
