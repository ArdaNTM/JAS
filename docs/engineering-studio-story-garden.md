# Öykü çatısında düzenlenebilir bitkiler ve toprak

Ayrıntılı çatı bahçesinde iki farklı bitki geometrisi var: dar koku otu
yaprakları ve daha geniş al yapraklar. Toplam 12 bitkinin dalları, eğimli
kalın yaprakları ve çanakları ayrı düzenlenebilir parçalardır. Yapraklar
dokuya yapıştırılmış düz görseller değildir. İki yatağın toprağı yamalı
yükseklik, çukur ve kabartma içeren kapalı ağdan oluşur; sulama çizgileri
de ayrı nesnelerdir. Doku ve ölçüler yerelde üretilir, dış varlık gerekmez.

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/build_story_game_assets_blender.py -- --brief core/tests/fixtures/son-seferin-isigi.json --output bahce --ayrintili-mekan --sahne-isigi gunduz

Işık bayrağı isteğe bağlıdır. Ayrıntılı seçenekte çatı GLB'si geometriyi
ve dokuları taşır; Blender dosyasında dallar, yapraklar, çanaklar ve
toprak ayrı ayrı düzenlenebilir. Düz blok görünümü değişmez.

Aynı çatıyı ikinci bir yeni klasöre üretip doğrula:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_environment_biome.py -- bahce bahce-tekrar

Test, gerçek Blender/GLB dosyalarında kaynak ağların kapalı olduğunu,
toprağın ölçülebilir biçimde düz olmadığını, iki bitkinin ayrı geometri
ürettiğini ve eş kaynakla tüm bitki/toprak koordinatlarının yeniden
üretildiğini doğrular. Bu, küçük ve biçimlendirilmiş bir oyun bahçesidir;
bitki türü simülasyonu, rüzgâr animasyonu, oyun içi sulama, fotogerçekçilik
veya ölçülmüş kare hızı iddiası değildir.
