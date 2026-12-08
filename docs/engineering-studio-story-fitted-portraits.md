# Özgün öykü portreleri ve mimik incelemesi

Öykü karakterleri, öne çıkan göz küreleri ve koyu boyun parçası yerine
yüze oturan göz kapakları, iris, göz bebeği, kaş, dudak ve kulak
kıvrımlarıyla üretilir. Saç ağı alın üzerine düz bir kapak atmaz;
saç çizgisi kalınlığı olan ayrı bir ağdır. Boyun, omuzdan çeneye
uzanan bir ten ağıdır; baş, boyun ve gövde kemiklerine ağırlıklıdır.

Özgün bir karakteri ayrıca özelleştirmek için
`core/tests/fixtures/son-seferin-portreleri.json` örneğindeki gibi yüz
çizgisi, saç kesimi, kaş biçimi, saç ve iris renklerini yaz. Her giriş
öyküde mevcut bir kimliğe bağlıdır. Fotoğraf, dosya yolu, gerçek kişi adı,
adres, betik veya harici model plan girdisi değildir. Öykü dosyasıyla
portre planının izlerini **ayrı ayrı** incele:

    python core/scripts/story_narrative_review.py goster --plan plan.json --portre-plani portreler.json
    python core/scripts/story_narrative_review.py uret --plan plan.json --onay OYKU_IZI --portre-plani portreler.json --portre-onayi PORTRE_IZI --cikti kendi-sahnem

Üretici, onaylanan portre dosyasının tam baytlarını dondurur. Öykü izinden,
kıyafet izinden ve varsa hareket izinden ayrı doğrular. Bir karakter
seçilmemişse eski renk paletinden türetilen özgün temel özellikler
kullanılır; aynı yeni fiziksel yüz geometrisi geçerlidir.

## Mimikleri 3B modelde aç

Blender'da **Göz kapama**, **Kaş kaldır** veya **Gülümseme** biçim
anahtarları, ilgili ağlarda ayrı düzenlenebilir. Gözler birbirinden
bağımsızdır. GLB'de kişiye ait saç ve iris malzemeleriyle biçim anahtarları
korunur. Bu, kamera ile insan yüzü izleme veya otomatik konuşma animasyonu
değildir.

Godot çıktısında öykü mekânından bir karakter seç, **Portreye yaklaş**'a
bas. Dört kaydırıcı içe aktarılan biçimleri değiştirir:
**Gülümseme**, **Sol göz kapama**, **Sağ göz kapama**, **Kaş kaldır**.
Portreden çıkınca veya başka karaktere geçince önceki değerler geri
gelir. İnceleme düzenlenebilir karakter dosyasını değiştirmez. Kalıcı
düzenleme için kendi karakter sahneni aç.

    python -B -m unittest discover -s core/tests -p "test_story_portrait_plan.py" -v
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_fitted_faces_blender.py -- kendi-sahnem portreler.json portre-kareleri
    python -B core/scripts/story_godot_export.py --paket kendi-sahnem --cikti kendi-godot
    godot --headless --path kendi-godot --script /tam/yol/verify_story_fitted_faces_godot.gd -- /tam/yol/portreler.json

Doğrulama, yeniden açılan Blender ve GLB'de ağırlık toplamlarını, gerçek
yer değiştirmelerini ve yüze oturan parçaları; Godot'ta dört denetimi
ve bir oyuncudan diğerine geçildiğinde değişikliklerin silinmesini
ölçer. Sabit kamerada nötr ve mimikli orijinal portre görselleri
GLB'den render edilir. Varlıklar stilize oyun karakterleridir.
