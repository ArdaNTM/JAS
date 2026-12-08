# Çatı bahçesi planını tarayıcıda düzenleme

Depodaki core/tools/story-garden-editor/index.html dosyasını Chrome veya
Edge'de aç. Aynı klasördeki üç yan dosya da gerekli. Sunucu, hesap veya
internet gerekmez. Sayfadan yalnız seçtiğin JSON dosyaları okunur; taslak
tarayıcıda kalıcı kayda yazılmaz. Kapatmadan önce planı indir.

1. Öykü dosyası seç ile onaylı veya inceleyeceğin öykü planını aç ve çatıyı
   seç. İstersen daha önce oluşturduğun bahçe planını da aç.
2. Yatağa tıklayarak ya da ekleme düğmesiyle bitki yerleştir. Üstten
   görünümde bitkiyi sürükle veya Tab ile seç, ok tuşlarıyla taşı. Shift
   ile 5 cm taşırsın. Sağdaki alanlarda türü, ölçüleri, yatağı ve kimliği
   değiştirebilirsin. Geri al/yinele son 24 düzenlemeyi saklar.
3. Başka bir bitkiye çok yakın veya ölçü sınırının dışında konum varsa
   düzelt; hatalı plan indirilemez. JSON önizlemesini açıp dosyayı indir.

Bu dosya onay değildir ve sayfa Blender'ı çalıştırmaz. Üretmek için hem öyküyü
hem indirdiğin bahçe planını mevcut CLI üzerinden gözden geçir:

    python core/scripts/story_narrative_review.py goster --plan plan.json --bahce-plani bahce-cati.json
    python core/scripts/story_narrative_review.py uret --plan plan.json --onay OYKU_IZI --cikti kendi-bahcem --ayrintili-mekan --bahce-plani bahce-cati.json --bahce-onayi BAHCE_IZI

## Test

Mevcut Playwright ve Chromium ile:

    python core/tests/verify_story_garden_editor_browser.py --chromium /yerel/chromium --output /tmp/bahce-tarayıcı.json

Test, gerçek tarayıcıda ağ engelini, dosya açmayı, yinelenen alan/UTF-8
hatalarını, imleç ve klavye düzenlemelerini, çok yakın bitkilerin engellenmesini
ve başarılı dosya indirmeyi sınar. Üretilen örnek tarayıcı dosyası, yukarıdaki
üretim komutuyla Blender ve Godot'a da aktarılmıştır. Bu görsel, iki boyutlu
bir yerleşim editörüdür; gerçek zamanlı 3B önizleme veya genel modelleyici değildir.


## Üretim izleri ve dönen dosyalar

Onay izlerini hesapla düğmesi yalnız bu ekrandaki öykü ve indirilecek
bahçe dosyasının SHA-256 izlerini gösterir. Komut örneği sabit dosya adları
kullanır; yüklenen dosya adlarını veya içeriğindeki komutları çalıştırmaz.
Planı değiştirirsen önceki izler ve sonuç kontrolleri kaldırılır. Düğme
Blender'ı başlatmaz ve onay vermez.

Yerel üretimden dönen manifest.json dosyasını aç. Sayfa, öykü ve bahçenin
iki izini ve çatıdaki düzeni karşılaştırır. Sonra aynı paketteki mekan-cati.glb
ve varsa genel/ayrıntı PNG karesini seçebilirsin. GLB dosyasının boyutu,
izi ve planlanan ayrı bitki parçaları denetlenir. PNG karesi, iz ve boyut
kontrolünden sonra ekranda gösterilir. GLB sayfada çalıştırılmaz veya 3B
olarak çizilmez. Eşleşme, dosyaların seçilen manifestle aynı olduğunu gösterir;
manifesti kimin oluşturduğunu veya modelin kalitesini doğrulamaz.

    python core/tests/verify_story_garden_handoff_browser.py --chromium /yerel/chromium --output /tmp/bahcem.json

Bu testin indirdiği bahçeyi gösterilen iki izle ürettikten sonra aynı
teste --package KLASOR ekle. Test eski izlerin kaldırılmasını, yanlış
manifest/değiştirilmiş GLB reddini ve doğrulanmış gerçek PNG'nin açılmasını
doğrular.
