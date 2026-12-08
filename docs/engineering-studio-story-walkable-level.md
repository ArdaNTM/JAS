# Yürünebilir özgün öykü mekânı

AURA'da **Diğer paneller → Görüntü stüdyosu → Mekân atölyesini aç**.
Öykü JSON'unu seç. Bir hücreye özgün oda ekle, mevcut öykü mekânına bağla
ve zemin malzemesini seç. Haritadaki hücrelere ok tuşlarıyla geç,
Enter ile seç. İki oda aynı duvarı paylaşıyorsa geçit açabilir,
genişliğini 95–180 cm arasında değiştirebilirsin. Geçit eklemezsen duvar
kapalı kalır. Başlangıç ve varış odalarını ayrı seç. Her hücre 4 × 4 m,
zeminler aynı kattadır.

**Mekân planını incele** ve **İncelenen mekânı indir** ayrı öykü ve mekân
izlerini verir. Bir düzenlemeden sonra eski iz silinir. Tarayıcı yalnız
geçici yerleşim çizimi ve rota gösterir; 3B üretim yapmaz, dosya yüklemez.
İndirdiğin tam JSON ile ayrı yerel üretim adımını kullan:

    python core/scripts/story_level_review.py goster --oyku-plani plan.json --mekan-plani oyku-mekani.json
    python core/scripts/story_level_review.py uret --oyku-plani plan.json --oyku-onayi OYKU_IZI --mekan-plani oyku-mekani.json --mekan-onayi MEKAN_IZI --cikti kendi-mekanim

Üretici, onaylanan JSON baytlarını dondurur. Öyküde olmayan kimlikler,
çakışan veya birbirinden kopuk odalar, köşeden geçit ve dış çözüm
girdileri reddedilir. Bu akış mevcut dekorlu öykü sahnelerini kopyalamaz;
onların mekân kimliklerine bağlanan yeni ve sade bir kat planı üretir.

## Çıktıyla ne yapılabilir?

- **oyku-mekani.blend**: zeminler, ortak duvarlar, kapı yanları, üst
  lentolar ve görsel eşikler ayrı düzenlenebilir parçalardır.
- **oyku-mekani.glb**: aynı ölçüler ve yerel malzemeler; harici doku yok.
- **godot/project.godot**: aç ve çalıştır. **WASD / oklar** ile yürü,
  **Q / E** ile dön, **R** ile başlangıca dön. Oyun kapsülü, görünen
  GLB'nin gerçek duvar/zemin üçgenlerinden oluşturulan katı yüzeyleri
  kullanır. Kaynak GLB proje içinde gerekmiyor; düzenlenebilir sahne
  kaydedilir. Bu tek katlı bir yürüyüş prototipidir, hazır oyun değildir.

Özgün örnek: `core/tests/fixtures/son-sefer-yuruyus-mekani.json`.
Denetim, Blender'da gerçek açıklık sınırlarına ışın gönderir. Godot
projeyi bağımsız yeniden açar: zemine basar, onaylı geçitlerden karakter
kapsülünü geçirir, kapalı ortak duvarda durur ve hedefe yürür.

    python -B -m unittest discover -s core/tests -p "test_story_level_plan.py" -v
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_level_blender.py -- kendi-mekanim inceleme.png
    godot --headless --path kendi-mekanim/godot --script res://verify_level.gd

### Oda döşemesi ve tavan ışıkları

Mekân planını inceledikten sonra **Döşeme atölyesini aç**. Oda ve köşe seçerek
bank, raf, çalışma masası ya da dolap ekleyebilir; yönünü, rengini ve yüzeyini
ayarlayabilirsin. Her odada bir sıcak, doğal veya serin tavan ışığı olabilir.
Mekânı düzenlediğinde döşemenin önceki incelemesi kapanır; kaydedilen döşeme
başka bir mekân JSON dosyasında, odalar aynı kalsa bile geçerli değildir.

İncelenen mekân ve döşeme dosyalarını ayrı ayrı indir. Önce mevcut `goster`
komutuna `--doseme-plani oyku-dosemesi.json` ekle. Listelenen eşyaları, ışıkları
ve onay izlerini kontrol ettikten sonra `uret` komutuna aynı dosyayı ve
`--doseme-onayi` ile gösterilen döşeme izini ver. Tarayıcı yalnız yerel JSON
hazırlar; dosya aktarma veya uygulama başlatma yapmaz.

Blender dosyasında ayrı düzenlenebilir mobilya parçaları, malzemeler ve
noktasal ışıklar bulunur. GLB gömülü geometri, malzeme ve ışık konumu/renk/güç
bilgilerini taşır; Godot üretimi bu bilgilerle gerçek ışık ve mobilya
çarpışmalarını oluşturur. Rota gerçek avatar hareketiyle yeniden kontrol
edilir. Bu çalışma, tek katlı 4 × 4 m oda planı ve özgün dört eşya biçimiyle
sınırlıdır; serbest yerleşim, haricî model ve doku, ya da fotogerçekçiliği
kapsamaz.

### Düzenlenebilir zemin kaplamaları

Oda planındaki **Zemin** seçimi yalnız renk değiştirmez. Ahşapta şaşırtmalı
ve bitişik hücrelerde farklı yönlenen tahtalar, taşta şaşırtmalı derzler,
seramikte desenli kareler, betonda geniş döküm panelleri üretilir. Desenler
yerel ve tekrar üretilebilir; doku dosyası veya dış kaynak gerekmez.

Blender'da **Düzenlenebilir döşeme kaplamaları** koleksiyonunu aç. Her odanın
kaplamasında ayrı, kapalı, kenarı kırılmış ağ adaları ve dört yüzey tonu
var. Düzenleme kipinde bir tahtaya veya karoya bağlı geometriyi seçip
değiştirebilirsin. GLB ve Godot paketinde gerçek ağ ve PBR yüzeyleri korunur.
Kaplama en fazla 8 mm yükselir, eşiğe değmez ve çarpışma katmanı değildir;
oyuncu daha önce onaylanan düz yapısal zemine basar.

### Farklı kotlarda bağlanan odalar

**Oda kotu** alanında 0, 24, 48, 72 veya 96 cm seç. Farklı kotlardaki bitişik
odalar için fark 24 cm, geçit genişliği 95–120 cm olmalı. Alt odadan en fazla
bir rampa yükselebilir. Örnek rotada oda kotları da gösterilir. Art arda
rampalarla daha yükseğe çıkabilirsin; aynı hücrede üst üste kat veya
asansör oluşturulmaz. Eski, düz yerleşimler aynı dosya biçimiyle açılır.

Rampanın gerçek katı ağı alt odada 1,50 m boyunca yükselir ve üst zemine
bağlanır. Oda mobilyaları, ışıkları, zemin kaplaması ve kapı lentosu oda
kotuna göre yerleşir. Üretim kontrolü hem çıkış hem iniş için aynı Godot
oyuncu kapsülünü kullanır; geçit açılmamış ortak duvarları geçit saymaz.
Bu bir oyun sahnesi prototipidir, bina veya erişilebilirlik standardı
uygunluğu iddiası taşımaz.

### Dış duvar pencereleri

Bir oda seçip **Pencere tasarımını aç**. Yalnız dışarıya bakan boş duvarlar
seçilebilir. Net açıklığı 70–160 cm genişlikte ve 60 ya da 90 cm yükseklikte
ayarla. Denizlik oda zemininden 90, 110 veya 130 cm yukarıdadır. Çerçeve
dört ayrı düzenlenebilir parçadan oluşur; açıklığı boş bırakabilir veya
saydam bir cam takabilirsin. Pencere bir oda geçidi değildir: Altındaki
katı duvar karakterin dışarı yürümesini engeller. Yükseltilmiş odalarda
ölçüler oda kotuna göre üretilir. Pencerenin baktığı hücreye yeni oda
eklemek için önce o pencereyi kaldır.

Düzenleme mevcut oda planının bir parçasıdır. Planı yeniden incele ve
normal yerel üretim adımlarını kullan. Önceki pencere içermeyen sürümler
açılmaya devam eder. Dış pencere ışık ve görüş açıklığı sağlar; bu sürümde
açılır kanat, kırılma simülasyonu, bina statik hesabı ve kaçış rotası
hesabı yoktur.

### Oda tavanları ve tepe açıklıkları

Odayı seç, **Tavan tasarımını aç** ve tavan ekle. Tam kapalı levhayı ya da
merkezde 60–160 cm (10 cm adımlı) kare tepe açıklığını seç. Ahşap ve sıva
yüzeyleri ayrı düzenlenebilir. Tavan altı, her odanın kendi zemininden
2,75 m yukarıda; levha kalınlığı 18 cm. Açıklık seçildiğinde dört ayrı
levha gerçek bir boşluk bırakır; cam, doku veya dış kaynak eklenmez.
Önceki pencereler, rampalar ve oda geçitleri korunur.

Blender'da **Düzenlenebilir tavan ve tepe açıklıkları** koleksiyonunu ayrı
incele. Godot projesinde **T** tuşu yalnız tavan görselini gizler veya geri
getirir; tavanın katı fizik yüzeyi, oda bağlantıları ve zemin değişmez.
Bu görsel kesit, malzeme ve ışık tasarımı içindir; statik hesap veya
aydınlatma standardı uygunluğu iddiası taşımaz.

### Hareketli kapı kanatları

Bir geçitte **Kapı kanadı tasarımını aç**. İki oda aynı kotta, net geçit
95–130 cm aralığında olmalı. Açılış odası ve yüzey seç; o odada yükselen
rampa, ikinci açılan kanat veya geçide yakın köşe eşyası olamaz. Oda
kaldırılır veya geçit kapatılırsa ilgili kanat da taslaktan kaldırılır.
Planı yeniden inceleyip önceki gibi onay izleriyle üret.

Blender dosyasında kanadın gerçek menteşe ekseni ve **1–16. karelerde**
açılma hareketi düzenlenebilir. Taşınabilir GLB kanadı kapalı başlangıç
konumunda taşır. Godot sahnesi bu ağdan hareketli çarpışma gövdesini
oluşturur. **F** ile yakındaki kanadı aç veya kapat. Karakter eşikte ya da
açılış alanındaysa önce biraz geri çekil; kanat hareket ederken yürüme kısa
süre durur. Kilit, kapı kırılması veya haricî giriş sistemi yoktur.

### Birbirine bağlı kapı kilitleri ve duvar kumandaları

Hareketli kapıda **Kilit kumandasını düzenle**. Kumandaya bir oda ve
geçitsiz, penceresiz bir duvar seç. Önceden kilitli kapıyı geçmeden
kumandaya erişmek gerekir. Birden çok kilitte yerel inceleme, gerçekten
çözülebilen kumanda sırasını gösterir; kendi arkasında kalan veya kapalı
döngü yapan kumandalar üretilemez. Oda başına uygun boş duvarlar seçilebilir,
bir duvara bir kumanda ve sahne başına en fazla sekiz kilit eklenir.

Godot sahnesinde yakındaki duvar kumandası için **G**, kapı için **F**.
Kumandaya basmadan kapı açılamaz; basınca turuncu gösterge yeşile döner.
**R** ile başladığın yere döndüğünde kumandalar açık kalır. Bu ilerleme
yalnız o yerel oyun oturumuna aittir ve başka dosyaya, AURA belleğine ya da
ağa yazılmaz. Blender/GLB kapı ve duvar parçalarını içerir; etkileşim
Godot paketinde çalışır.
