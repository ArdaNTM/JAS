# Öykü mekânları: biçimlendirilmiş mimari ve açık geçitler

Ayrıntılı mekân geçişi artık üç düzenlenebilir mimari bölüm de ekler.
Avludaki arka duvarın bir kısmı taş kemerli geçide dönüşür. Geçit
duvarın iki yanında da açıktır; ayrı kemer taşları, eşik, iç yan duvar
ve döşeme derzleri düzenlenebilir. Atölyede arka panel gerçek pencere
boşlukları, pervazlar ve dikmelerle bölünür. Eğimli metal çatı, kirişler,
kenetler ve yağmur oluğu üst bahçedeki bakım alanını örter.

Ayrıntılar yerel UV ve gömülü doku kullanır. Düz blok görünümü
değişmez; ayrıntılı seçenekte yeni geometri hem Blender dosyasına
hem GLB'ye yazılır. Karakterlerin öyküdeki başlangıç noktaları aynıdır.

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/build_story_game_assets_blender.py -- --brief core/tests/fixtures/son-seferin-isigi.json --output ayrintili-oyku --ayrintili-mekan
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_environment_architecture.py -- ayrintili-oyku

Test, gerçek Blender dosyaları ve yeniden içe alınan GLB'lerde kemerin
gövde genişliği boyunca iki yönlü açık kaldığını, üst ve yan taşların
ışınları kestiğini; pencerenin iki açıklığından görüş geçtiğini ve
çatı altında ölçülen yüzeyin eğimli olduğunu doğrular. Bu, görsel
varlık ve geometri testidir. Oyun içi kapı animasyonu, yön bulma,
otomatize çarpışma katmanı, yağış simülasyonu, yapısal mühendislik
veya bir yapı standardına uygunluk iddiası değildir.
