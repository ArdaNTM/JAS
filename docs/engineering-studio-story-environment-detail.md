# Öykü mekânları: yerel doku ve ayrıntı geçişi

İncelediğin aynı öykü planıyla düz yerleşim veya **ayrıntılı mekân** çıktısı alabilirsin. Yeni seçenek, mevcut kurgusal sanat tariflerini çalıştırır; dışarıdan doku indirmez veya kullanıcı metninden kod çalıştırmaz. Üretilen 3B dosyalar yerel kalır. Taslağın onay izi değişirse üretim başlamaz.

- Giriş avlusuna taş döşeme, tuğla, metal saçak, duyuru panosu, bank ayrıntıları ve hissedilebilir peron plakaları.
- Atölyeye ahşap çalışma yüzeyi, raf ve kutular, kablo hattı, düzenleme paneli ve gösterge parçaları.
- Çatıya toprak yatakları, metal korkuluk ve bükümlü, gerçek geometriyle oluşturulan bitki yaprakları.

Malzeme renkleri ve yüzeyleri kaynak kodundaki yerel tariflerden oluşur. Her mekânın metre ölçekli UV koordinatları, GLB içine gömülü 96×96 PNG renk dokuları ile metalik/pürüzlük değerleri vardır. Blender çalışma dosyası aynı nesneleri ve paketlenmiş dokuları, ayrıca düzenlenebilir üç nokta ışığını ve Cycles kamerasını korur. Kamera ve ışık GLB’ye yüklenmez; hedef oyun motorunda ayrı ışık kurulabilir. Öyküdeki karakter başlangıç kimlikleri ve koordinatları değişmez.

## Kullanım

Önce “goster” ile aynı planı incele ve yazılan onay izini al. Ardından yeni bir çıktı klasörü seç:

    python core/scripts/story_narrative_review.py uret --plan plan.json --onay <onay-izi> --cikti ayrintili-paket --ayrintili-mekan

Yalnız yerel örnek için doğrudan Blender tarifi:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/build_story_game_assets_blender.py -- --brief core/tests/fixtures/son-seferin-isigi.json --output ayrintili-paket --ayrintili-mekan

Eski blok çıktısı bozulmaz. Aynı komutu bayraksız ve başka bir klasöre çalıştırıp sonra karşılaştırabilirsin:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_environment_detail.py -- ayrintili-paket duz-paket onizleme-png

## Doğrulamanın kapsamı

Test, üç GLB’de farklı gömülü dokuları ve UV’leri okur, Blender kayıtlarıyla modelleri yeniden açar, PNG önizlemelerini üretir ve düz/ayrıntılı çıktılardaki doğuş koordinatlarını karşılaştırır. Yeni dekorlar başlangıç noktalarının etrafında basit sınırlayıcı kutu kontrolünden geçer. Bu, oyun motoru navigasyonu, fizik çarpışması, taranmış gerçekçi malzeme, AAA görsel kalite veya herhangi bir ölçekte serbest biçimli modelleme iddiası değildir. Gerçek Ollama taslağı modeli kurulu ve bulut özellikleri kapalı olduğunda ayrıca denenmelidir.
