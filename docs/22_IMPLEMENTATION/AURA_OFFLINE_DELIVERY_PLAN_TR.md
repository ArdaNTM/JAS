# AURA: bilgisayar kapalıyken geliştirilecek paket

Bu belge [24 modüllük ürün yol haritasını](./AURA_EXPERIENCE_ROADMAP_TR.md) tamamlar. Hedef: kodu, kurulum adayını ve tekrarlanabilir doğrulama paketini hazırlamak. Taslak, simülasyon veya başarılı CI sonucu gerçek Windows/donanım kabulü değildir. Başlangıç: taslak PR 259, 131 arayüz testi ve 12 GitHub kontrolü başarılı; gerçek kamera/Windows kabulü açık.

| Aşama | Windows kapalıyken bitirilecek yazılım | Sonda gerçek cihazda veya ayrı izinle |
|---|---|---|
| 1 · Türkçe iletişim | Doğal Türkçe niyetleri izinli ve geri alınabilir yerel kontrollere bağla; belirsizi öneride bırak. Piper, STT ve “Hey AURA” hazırlığı ve güvenli kapatma, yerel bildirim ve sessiz saatler, sesli/yazılı yedek akış, denetimli Evrim taslakları ve geri alma. | İlk/sıcak STT ve Piper gecikmesi, Türkçe doğruluk, gürültü ve yanlış uyandırma; mikrofonun bırakılması ve gerçek yerel model. |
| 2 · Görüş ve hafıza | Elle seçilen pencere veya kamera karesini yerel OCR/görüye bağla. Kullanıcının seçtiği belgeleri sınırlı oku, kaynakla yanıtla ve indeks temizleme ekle. GLB ve genel etkileşimli 3B modelleme; döndürme, yakınlaştırma, parça ayırma, animasyon, dışa aktarma, düşük donanım önizlemesi. El hareketini yalnızca açık sahnede ve doğrulanmış çevrimdışı bir model bulunduğunda bağla. | Canlı pencere ve kamera görüntüsü, Türkçe OCR, gerçek el takibi, farklı ışık ve takip kaybı, gerçek GPU ve WebGL. |
| 3 · İş istasyonu | Ses/ekran/pencere için geri alınabilir yerel sürücüler; geliştiriciye inceleme, test taslağı ve kendi kodunda yalıtılmış çalıştırma (otomatik uygulama yok); izinli web okuma ve yerel dışa aktarma; saat dilimi, iptal ve yineleme korumalı kurallar. | Gerçek Windows sürücüleri ve önceki değerlerin geri yüklenmesi; kişisel klasör/hizmet erişimi ayrı izinle. |
| 4 · Üretkenlik | Yerel takvim ve çakışma, seçilmiş e-posta özeti/taslağı, notlarla görev çıkarma, medya kısma/geri yükleme. Senkronizasyon ve uzak özet için sahte hizmetle sözleşme testleri, yinelenen kayıt ve çakışma koruması. | Kişisel hesap bağlantıları ve gerçek entegrasyonlar ayrı izinle. Gönderim önceden onaylanır; gerçek ses davranışı ayrıca ölçülür. |
| 5 · Orkestrasyon | Kurulu yerel modeller için hazır olma, görev yönlendirme ve maliyetsiz geri dönüş; sınırlı, iptal edilebilir paralel işler; salt okunur IoT durum adaptörleri ve izinli ortam için pasif ağ görünümü. | Gerçek yerel model ve donanım, izinli akıllı ev ve ağ bağlantıları ayrı kapsam/izinle. Aktif tarama veya fiziksel eylem varsayılmaz. |
| 6 · Sağlamlaştırma | Varsayılan kapalı yerel biyometrik hazırlık, canlılık test düzeneği ve silme seçeneği; kısa ömürlü oturumlu özel mobil erişim; eklentilerde imza/bütünlük/izin önizlemesi; sürümü sabit Windows bileşenleri, yükseltme/geri dönüş ve doğrulama komutu. | Temiz Windows kurulumu, Passkey ve ayrı onaylı biyometri, telefonla özel bağlantı, yedekten gerçek geri dönüş. Biyometri Passkey’in yerini almaz. |

## Ek öneriler

- **Yerel tanılama:** Model, ses, kamera, depolama ve Core hazır olma durumu; kişisel içerik, dosya yolları ve kimlik bilgileri ayıklanmış dışa aktarma.
- **Hız ve kaynak sınırı:** İlk/sıcak çalışma, işlem kuyruğu, CPU/GPU geçişi ve iptal; 3B için düşük donanım seçeneği. Karşılaştırma kurgusal sabit girdilerle tekrarlanabilir.
- **Güvenli mod ve geri dönüş:** Bir tıklamayla geçici özellikleri ve işleri durdurma; sürüm, ayar ve veri şeması için kontrollü yükseltme ve geri yükleme. Kalıcı değişiklikler mevcut Owner onayından geçer.
- **Erişilebilir arayüz:** Mikrofon, kamera veya WebGL olmasa da eşdeğer yazı, klavye ve düz/2B görünüm; izin durumunun ve “çevrimdışı / simülasyon / gerçek” ayrımının görünür olması.
- **Model ve eklenti envanteri:** Kaynak, lisans, sabit sürüm/bütünlük, ağ davranışı ve veri erişim kapsamı. Lisansı ya da mahremiyet sınırı belirsiz bileşen devreye alınmaz.
- **Tek kabul raporu:** Sabit commit ve test girdisiyle Windows betiği yazılım kontrollerini toplar. Kullanıcı katılımı gereken adımları “denenmedi” olarak listeler; mikrofon, kamera ve Passkey kendiliğinden açılmaz.

## Bitirme kuralı ve Windows mesajı

Her çalışma paketinde işlevi tamamla, sonra test ve derleme kanıtını kaydet; salt önizlemeyi tamamlandı sayma. Benzer değişiklikleri tek taslak PR’da birleştir. Ücret, ana dala yazma, canlı dağıtım, Codespaces, onaysız hesap/cihaz erişimi veya buluta veri gönderme yok. Kamera ve biyometriyi geliştirme sırasında gerçekten açma. Uygun çevrimdışı sağlayıcı veya ayrı izin yoksa ilgili modülü bloke olarak belirt ve diğer işlere devam et. Hücum amaçlı otomasyon veya işlevsel silah tasarımı yok.

Windows adımına ancak bağımsız yapılabilen kod, entegrasyon, testler ve kurulum girdileri tamamlandıktan sonra geç. Yazılım hazırlığıyla gerçek donanım kabulünü ayrı raporla. Kullanıcı Windows doğrulamasını istediğinde özel sohbetinde ayrıntılı bir mesaj ver: doğru dal/sürüm, başlamadan önce gerekenler, scripts/Verify-AURA.bat ile tek tık kontrol, elle yapılacak her izinli adım, beklenen sonuç, bir adım başarısız olursa yapılacaklar ve hangi hassas olmayan rapor satırlarının paylaşılacağı. Kullanılmayan cihazı, hesabı veya passkey’i otomatik açma.

### Paylaşılabilir yazılım raporu

Çift tıklanan doğrulayıcı özetin sonunda ayrı bir paylaşılabilir satır verir. Aynı satırları JSON olarak almak için Windows'ta depo kökünden scripts\Verify-AURA.bat --share-safe çalıştır. Yalnızca doğrulanmış sürüm özeti, sabit kontrol kimlikleri ve sonuç kodları bulunur; dosya yolları, ayar değerleri, cihaz etiketleri, ekran/metin çıktısı ve günlükler dahil edilmez. Canlı Windows doğrulaması otomatik olarak başarılı sayılmaz. Rapor üretmek uygulamayı, mikrofonu veya kamerayı başlatmaz.

### Yerel Ollama model kontrolü

Araçlar'daki **Yerel modelleri kontrol et** düğmesi yalnızca AURA Core'un aynı
makinedeki Ollama yapılandırmasını (`AURA_BACKEND_ENDPOINT`) kullanır.
Sohbet için `AURA_MODEL` kontrol edilir; kod ve görsel rolleri için istenirse
`AURA_LOCAL_READINESS_CODE_MODEL` ve `AURA_LOCAL_READINESS_VISION_MODEL`
ortam değişkenlerine aynı yerel Ollama'da beklenen tam etiketler yazılır. Bu
değişkenler yalnızca kurulum kontrolünü etkiler, model seçimini veya çalışmasını
değiştirmez. Model indirme, bulut sağlayıcısına bağlanma veya modelde görev
çalıştırma yapılmaz. **Kurulu** ifadesi yalnızca yerel listede tam etiketin
bulunduğu anlamına gelir; modelin yüklenebildiği veya uzmanlık gereksinimini
karşıladığı ayrıca sınanmalıdır.

### Windows veri imajları için çevrimdışı metadata doğrulaması

Kurulum öncesi rapor, PostgreSQL ve Qdrant adayının ham imaj indeksi ile
`linux/amd64` manifestini ayrı olarak denetler. Varsa, bağımsız olarak alınmış
orijinal JSON baytları `version_lock/windows-data-services.oci-metadata/`
altında `postgres.index.json`, `postgres.linux-amd64.json`,
`qdrant.index.json` ve `qdrant.linux-amd64.json` olarak tutulur. Dosyaları
yeniden biçimlendirmek özetlerini değiştirir. Kontrol hiçbir şeye bağlanmaz,
imaj indirmez veya çalıştırmaz. `metadata-verified` yalnızca aday özetlerine
ve platform tanımına uygunluğu ifade eder; imaj katmanlarının doğrulandığı,
üretime onay verildiği veya temiz Windows kurulumunun tamamlandığı anlamına gelmez.

Paket için gereken kesin yapılandırma ve katman özetlerini, indirme yapmadan
listelemek için depo kökünde `python scripts/check_windows_bundle_inputs.py
--candidate-blob-plan` çalıştır. JSON, her imajı linux/amd64 manifest özetiyle
tanımlar, katman sırasını korur ve yinelenen içerikleri depolama hesabında bir
kez sayar. Boyut toplamı yalnızca listelenen sıkıştırılmış OCI gövdeleri ve
yapılandırma dosyaları içindir; kurulan boyut değildir. Komut dosya yazmaz,
Docker çağırmaz, ağdan veri çekmez, kurulum profili oluşturmaz. Bir adayın
metadata kanıtı geçersizse kısmi plan vermeden 1 ile çıkar. Başarı, katman
bütünlüğü, güvenlik onayı veya Windows kurulum başarısı değildir.

Zaten elinde bir yerel OCI klasörü varsa, `python -B
scripts/check_windows_bundle_inputs.py --check-candidate-cache "YEREL_OCI_KLASORU"`
ile adayın `blobs/sha256` içindeki dosyalarını salt okunur denetle.
Yalnızca beklenen dosyalar okunur; boyut ve SHA-256, depodaki doğrulanmış
metadata üzerinden karşılaştırılır. 0 tüm aday baytlarının eşleştiğini,
1 eksik veya uyuşmayan içerik olduğunu, 2 kontrolün başlatılamadığını
belirtir. Sonuçta dosya yolu, ad veya içerik yerine yalnızca sayılar vardır.
Denetim boyunca değiştirilmeyen, güvendiğin bir yerel klasör kullan.
Araç hiçbir şey indirmez, katmanları açmaz, kurulum yapmaz; tüm dosyalar
eşleşse bile üretim onayı veya Windows kabulü sayılmaz.

Türkçe OCR veya Türkçe + İngilizce seçiliyken yerel Tesseract Türkçe
verisini yükleyemediğini bildirirse AURA sonucu göstermez; dil paketi
uyarısı verir. Türkçe paketi otomatik indirilmez. Türkçe metnin doğru
okunması, mevcut izinlerle ve kurulu dil paketiyle ayrıca doğrulanır.

### Arayüz açılmazsa

AURA web sunucusu ayaktaysa, normal adresin sonuna `/recovery.html` ekle
(örneğin `http://127.0.0.1:5173/recovery.html`). Bu sayfa ana arayüzün
JavaScript’ine bağlı değildir. Masaüstü geliştirici oturumunda PowerShell
üzerinden `aura-ui` klasöründe
`cmd /d /c 'set "AURA_UI_RECOVERY=1" && node_modules\.bin\electron.cmd .'`
kullanılabilir; yerel Electron önceden kurulu olmalıdır. Bu başlatma Core’u,
HUD’ı ve masaüstü köprüsünü yüklemez. Pencereyi kapatıp AURA’yı standart
yoldan açmak normal oturumu geri getirir. Bu bir veri geri yükleme işlemi
değildir ve başka oturumları durdurmaz.

Tesseract dil dosyaları standart dizinin dışında, sahibi tarafından
hazırlanmış yerel bir klasördeyse, isteğe bağlı
`AURA_TESSERACT_DATA_DIR` ayarına mutlak klasör yolu verilebilir.
İstek gövdesinden klasör seçilemez; mevcut Owner/OCR izinleri değişmez.
Ayar yoksa Tesseract’ın varsayılan yerel dizini kullanılır.

Gerçek Türkçe yazılım deneyi, Apache-2.0 lisanslı
[Tesseract tessdata_fast 4.1.0 Türkçe verisi](https://github.com/tesseract-ocr/tessdata_fast/blob/65727574dfcd264acbb0c3e07860e4e9e9b22185/tur.traineddata)
ile yapıldı. Doğrulama girdisi SHA-256:
`7393381111e1152420fc4092cb44eef4237580d21b92bf30d7d221aad192c6b7`.
Dil dosyası depoya eklenmez veya uygulama tarafından indirilmez.
Bu yazılım deneyi fiziksel Windows/kamera kabulü değildir.

Yerel takvim panelinden tek seferlik bir etkinlik ayrı bir taslağa
kopyalanabilir veya boş taslak açılabilir. Başlık ve tarihleri düzenle,
taslağı önizle, ardından ayrı bir `.ics` dosyası indir. Saatli girişler
UTC’dir; tüm gün bitişi hariçtir. Yeni kimlik kullanılır; kaynak dosya
değişmez. Davet, hesap bağlantısı veya takvim eşitlemesi yoktur.
Dosya biçimi için [iCalendar, RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html).

### Çevrimdışı el modeli deneyi

[OpenCV Zoo avuç algılama](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/palm_detection_mediapipe)
ve [21 noktalı el modeli](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/handpose_estimation_mediapipe)
için klasör lisansları Apache-2.0 olarak incelendi. İki adayın orijinal
ONNX dosyasının özeti ve boyutu, aynı commit’teki Git LFS kayıtlarıyla
eşleştirildi. Adaylar uygulama ile dağıtılmaz veya indirilmez.

Geliştirici deneyi: önceden hazırlanmış geçici Linux Python ortamında
OpenCV headless 4.12.0.88 ve NumPy 2.2.6 kullanarak
`unshare -Urn python -B scripts/check_offline_hand_models.py YEREL_MODEL_KLASORU`
çalıştır. Betik normal ağ ortamında çalışmayı reddeder; yalnızca geri
döngü arabiriminin bulunduğu, dış rotası olmayan ortamda kabul edilen
yerel dosyalarla sabit boş tensörleri CPU’da çalıştırır. Açılış ve ilk/sonraki
süreleri raporlar, kamera açmaz, gerçek el takibi sonucunu veya Windows
uyumluluğunu doğrulanmış saymaz.

Bir sonraki yazılım deneyi, avuç tespiti ve 21 noktalı el modelini aynı
tek kare akışında birleştirir. `unshare -Urn python -B
scripts/check_offline_hand_frame.py YEREL_MODEL_KLASORU ORNEK.ppm` yalnızca
sınırları doğrulanmış ikili RGB PPM dosyasını alır. Bağlantısız Linux
oturumunda, [OpenCV Zoo’nun lisanslı animasyonunun ilk karesindeki
kırpılmış örnekle](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/handpose_estimation_mediapipe/example_outputs/mphandpose_demo.webp)
bir el ve 21 ayrı nokta bulundu; boş karede hiç el bulunmadı. Örnek
kare `[0]` ve `290x360+55+10` kırpmasıyla seçildi, RGB PPM SHA-256:
`7172b407f8cb60ecf9e12b350489ce3079066c4a029d7b20f247cc0df984b61e`.
Görsel ve noktalar çıktıya, depoya veya AURA verisine yazılmaz.
Canlı kamera, takip kararlılığı, 3B kontrol ve Windows kabulü ayrıdır.

Sahne bağlantısı deneyi:
`unshare -Urn python -B scripts/prove_offline_scene_hand.py YEREL_MODEL_KLASORU POZITIF.ppm BOS.ppm`.
Boş girdi 280×300 siyah, ikili RGB PPM (SHA-256
`f451f6e4f2b792c4676d89f8a9d1ba639799baa6535ae9989d83fe6769d385f8`).
Yalnızca iki sabit dosya kabul edilir. Modelin 21 noktası geliştirici
deneyindeki yerel borudan geçer, ekrana veya dosyaya yazılmaz. Sahneye
yalnızca başparmak, işaret parmağı ve güven değeri ulaşır. Açık elde
sıkıştırma hareketi üretilmediği ve boş karede takip kaybının
iletildiği gerçek modelle doğrulanır. Ayrıca 250 ms üstü model yanıtı
sahne oturumunca atılır. Bu deney canlı kamera açmaz, Windows çalışma
ortamını kurmaz veya gerçek 3B hareket kabulü sayılmaz.

WebAssembly uyumluluk deneyi: MIT lisanslı
[ONNX Runtime Web 1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0/js/web)
sürümünün npm dağıtımı ve üç çalışma dosyasının özetleri doğrulandı.
Geliştirici ortamında `unshare -Urn node scripts/check_offline_hand_wasm.mjs
YEREL_ORT_DIST YEREL_MODEL_KLASORU` komutu iki sabit boş tensörü
tek iş parçacığıyla çalıştırır. Ağ rotası veya dış arabirim olan ortamı
reddeder; ayrıca JavaScript `fetch` kapalıdır. İki imaj modeli de
doğrulanan yerel WASM baytlarından çalışmış ve beklenen tensörleri
üretmiştir. Sonuç Node/Linux içindir. Tarayıcıda worker ve ağ politikası,
Windows uyumluluğu, kamera ve hareket kabulü henüz doğrulanmamıştır.
AURA çalışma bağımlılığı, paketlenmiş model veya otomatik indirme eklenmez.

Gerçek tarayıcı deneyi:
`node scripts/check_offline_hand_browser.mjs YEREL_CHROMIUM YEREL_ORT_DIST YEREL_MODEL_KLASORU YEREL_ORNEK_KLASORU`.
Yönlendirmesi olmayan geliştirici Linux ortamında geçici bir
`127.0.0.1` sunucusu açar; önceden doğrulanmış varlıkları verir ve test
bitince kapanır. Ayrı Chromium worker’ında `connect-src 'none'` etkindir.
Aynı makinedeki deneme isteğinin worker’dan sunucuya ulaşmadığı, buna
rağmen iki sabit boş tensörün çalıştığı [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/)
158.0.8127.107 ile doğrulandı. Tarayıcı yalıtımını kapatan bayrak
kullanılmadı; kamera ve mikrofon izinleri açıkça kapalıydı.
Bu geliştirici deneyi AURA’ya yeni bir sunucu, indirme ya da kalıcı
bağımlılık eklemez; Windows veya gerçek hareket kabulü değildir.

Tarayıcıdaki tek kare deneyi artık, önceki sabit
`hand-demo-positive.ppm` dosyasını (yukarıdaki SHA-256) alıp avuç
algılamayı, bileğe göre kırpmayı ve 21 noktanın görüntü koordinatlarına
geri taşınmasını worker içinde birlikte çalıştırır. Aynı boyda boş kare
sıfır el, kırpılmış örnek ise 21 ayrı noktalı bir el döndürdü. Ham
nokta verileri dışarı çıkmaz; raporda yalnız sayılar vardır. Bu test
kurulum veya canlı AURA kamera bağlantısını etkinleştirmez.

AURA'nın gerçek tarayıcı arayüzünde artık sadece açık 3B görünümden
**El modeli çalışıyor mu?** kontrolü başlatılabilir. İsteğe bağlı
`AURA_HAND_WORKER_ASSET_DIR`, önceden hazırlanmış mutlak yerel klasörü
gösterir. Tüm WASM/ONNX sürümleri ve dosya özetleri eşleşmezse yol
kapalı kalır. Uygulama dosya indirmez veya buluta bağlanmaz.
İki model boş girdilerle sınanır; kamera açılmaz, hareket uygulanmaz.
İptal edildiğinde veya panel kapandığında worker ve bekleyen okuma durur.
Bu seçenek yalnız AURA'nın 127.0.0.1 üzerindeki Vite dev/preview
sunumuna bağlıdır; Electron dosya sunumu veya canlı Windows kabulü değildir.

Yerel model paketi hazırken açık 3B sahnede önce **Yerel kamerayı aç**,
sonra ayrı olarak **El kontrolünü başlat** seçilir. Başparmak ve işaret
parmağının üç geçerli karede yaklaşması seçim, sıkıştırma sürerken
hareket ise yalnızca açık sahnede sınırlı döndürme üretir. İki el, takip
kaybı veya gecikmiş sonuç seçimi askıya alır. Kamera veya panel kapanınca
kare örneklemesi ve worker durur. Sadece el kontrolü kapatılırsa kamera
önizlemesi açık kalabilir. Kamera kareleri yalnızca yerel bellekteki
worker’a aktarılır, kaydedilmez ve dışarı gönderilmez. Kimlik doğrulama,
cihaz kontrolü ve iki elle canlı yakınlaştırma bu işleme bağlı değildir.

Gerçek Chromium + AURA Vite geliştirici deneyinde, test kodunun ürettiği
sahte kamera akışı kullanıldı. Model örnek karede eli, boş karede sıfır eli
döndürdü. Ayrı başlatma/durdurma ve kamera akışının temiz kapanması
doğrulandı. Tek tık Windows doğrulamasına sentetik hareket kodu testleri
eklendi; fiziksel Windows kamerası ve gerçek el ile kabul ayrı kalır.

El kontrolü düğmesinden önce **İki elle yakınlaştır** modu seçilirse
tek elin seçim ve döndürme hareketleri devre dışı kalır. İki el sabit
tutulduğunda başlangıç mesafesi öğrenilir. Eller açılınca yakınlaşır,
kapanınca uzaklaşır; küçük titreşimler ve çok hızlı adımlar sınırlandırılır.
Bir el kaybolduğunda veya sonuç güvenilir olmadığında kamera konumu
olduğu yerde kalır ve yeniden üç kararlı örnek beklenir. Bu kontrol
sentetik el gözlemleriyle sınandı, gerçek iki elle Windows kabulü açık.

Tek tık doğrulayıcı, `AURA_HAND_WORKER_ASSET_DIR` ayarlıysa el modeli
paketindeki beş dosyanın boyut ve SHA-256 değerini çalıştırmadan karşılaştırır.
Paket seçilmemişse `not-configured` bildirir ve bu, diğer kontrolleri
başarısız saymaz. Paylaşılabilir özette yalnız durum etiketi bulunur;
dosya yolları ve veri içeriği yoktur. `verified` sadece paket baytlarının
eşleştiğini gösterir; kamera veya canlı hareket doğrulanmış olmaz.

Ses hazırlığı panelindeki **Mikrofonsuz Türkçe tanımayı ölç** seçeneği
Piper'dan bir sabit Türkçe cümle üretip aynı yerel WAV’ı üç kez tanıtır.
İlk ve sonraki istek süreleri ile tam eşleşme sayısı gösterilir;
tanınan metin komut alanına gönderilmez ve mikrofon açılmaz.
Benchmark, [faster-whisper’ın yerel önbellekten yükleme seçeneği](https://github.com/SYSTRAN/faster-whisper/blob/master/faster_whisper/transcribe.py)
ve yerel tokenizer dosyasıyla çalışır; eksik model indirilmez. İlk istek,
soğuk model açılışı veya gerçek mikrofon gecikmesi diye sunulmaz.
