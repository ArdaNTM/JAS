# Tek Derin’in ayrık Godot incelemesi

Bu deneme önceden incelenmiş **tek bir Derin teslimini**, onaylı
Godot projesindeki **tek bir mekân dilimiyle** ilişkilendirir. Diğer karakterleri
taşımaz, eski sahneyi değiştirmez ve oyunda karakter değişimi yapmaz.
Özgün proje kadrosunun sayısına yeni bir sınır koymaz.

Sanat klasörüne mevcut onaylı teslimden yalnız oyku.json,
aura-karakter-yerel-inceleme.json, karakter.blend, karakter.glb ve
karakter.png dosyalarını ayrı bir kopya olarak koy. Aynı adlı başka bir Derin
sürümü kabul edilmez; modelin ve tarayıcı incelemesinin kesin izleri sabittir.
Godot proje dosyaları ayrı kalır. Proje kaynağındaki Derin ve mekân kayıtları
sanat teslimiyle tam eşleşmelidir.

Aşağıdaki yer tutucuları onaylanan gerçek dosya ve izlerle değiştir.
--sahne, görünen mekân adı değil, Godot teslimindeki tam dilim kimliğidir.

    python core/scripts/story_actor_godot_preview.py goster --sanat SANAT --sanat-onayi SANAT_IZI --proje PROJE_JSON --godot-teslimi GODOT_PROJESI --teslim-onayi GODOT_IZI --karakter derin-kurgu --sahne p0001-hangar > inceleme.json

    python core/scripts/story_actor_godot_preview.py hazirla --sanat SANAT --sanat-onayi SANAT_IZI --proje PROJE_JSON --godot-teslimi GODOT_PROJESI --teslim-onayi GODOT_IZI --karakter derin-kurgu --sahne p0001-hangar --plan inceleme.json --onay INCELEME_JSON_IZI --cikti YENI_AYRI_KLASOR

Ardından aynı seçimle dogrula --plan inceleme.json --onay INCELEME_JSON_IZI
--ayrik YENI_AYRI_KLASOR komutu, yeni dosyaların da bozulmadığını kontrol eder.
Bu kontrolü Godot’a açmadan önce yap. Klasörü Godot’ta **ayrı proje** olarak
açıp yanında gelen GLB’yi inceleyebilirsin; ana projeyi açmak gerekmez.
Yerel geliştirici doğrulayıcısı da aynı klasördeki modeli içe alıp
düzenlenebilir .tscn olarak yeniden açar.

53 kemik ve 7 şekil anahtarı doğrulanmış model özellikleridir. Yürüyüş,
selamlama veya oyun avatarı işlevi değildir; animasyon klibi eklenmez.
Yeni Derin revizyonu yeni denetim ve yeni onay gerektirir. Python komutu
Blender, Godot, eklenti, ağ veya araç çalıştırmaz.

## Ayrı dudak duruşu denemesi

Hazırlanan üç dosyalı paket ve özgün Derin değişmez. Ayrı, kesin izi sabit veri
dosyasını `derin-dudak-denemesi.glb` adıyla bu paketin dışında tut. Beklenen
SHA-256 izi `38797363b204d3fa0850128d94a2b44a863ac10734d978353c4eb5e9993e1984`.
Bu dosyayı Godot'a bağımsız model olarak ekleme: sekizinci şekil burada
yalnız doğrulanmış konum ve normal farklarını okumak için kullanılır.

    python core/scripts/story_actor_review_launch.py --ayrik AYRIK_KLASOR --onay INCELEME_JSON_IZI --godot MUTLAK_MOTOR_YOLU --motor-onayi GODOT_IKILI_IZI --dudak-deneme AYRI_YOL/derin-dudak-denemesi.glb

Açılışta **Özgün ağız** seçilidir. **Ayrı dudak duruşu denemesi** aynı pozda
ağız kenarındaki küçük düzeltmeyi gösterir. Çene açılırken veya gülümseme
belirirken düzeltme azalır ve özgün geometri devralır. Eşlenmiş yakın plandaki
geçici pozlar da aynı kurala uyar; düzenlediğin poz, A/B kayıtları ve geri
alma geçmişi değişmez. Bu seçenek, ayrı göz denemesiyle aynı oturumda
açılmaz. Cihaz, ağ, dışa aktarma, üretim yetkisi veya kalıcı kayıt eklenmez.
`--kanit` yerel Godot denetimidir; kullanıcının görsel kabulü, canlı yüz
izleme veya Windows performansı değildir.

Dudak merkezine odaklanan ikinci denemeyi ayrıca açmak için aynı komuttaki
`--dudak-deneme` yolunu sabit adlı `derin-merkez-dudak-denemesi.glb`
dosyasına ver. Beklenen SHA-256 izi
`d030426ee5a200977feac7e40583b4cd71eacc7066b784de0b5c9ff6c31454f5`.
Bu oturumda menüde **Merkez dudak duruşu denemesi** görünür. İlk deneme
dosyasının izi ve kullanımı değişmez. İki deneme birleştirilemez; ayrı
ayrı açıp her birini kendi özgün görünümüyle karşılaştır.
