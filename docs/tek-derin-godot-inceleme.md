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
