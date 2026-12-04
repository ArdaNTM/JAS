# AURA ürün yol haritası

Bu plan 24 modülün uygulama sırasını ve kabul sınırlarını tanımlar. Yol haritası, bir hesaba bağlanma, izin verme veya canlı sisteme dağıtma talimatı değildir. Yerel ve ücretsiz seçenek varsayılandır. Bilinmeyen ücret veya lisans kabul sayılmaz. Ücret doğuran bir işlem yapılmaz; buluta veri göndermek için ayrıca kapsamı belirtilen kullanıcı onayı gerekir.

| Aşama | Modül | İlk doğrulanabilir teslimat |
|---|---|---|
| 1 · Günlük iletişim | Niyet yönlendirme | Önce açık sahneye doğal Türkçe komutlar; sonra yalnızca izinli niyetleri önerebilen yerel sınıflandırıcı. |
| 1 | Türkçe ses ve uyandırma kelimesi | Mevcut yerel Türkçe Piper yolunu Windows'ta ölç; “Hey AURA” açık izinle, görünür dinleme göstergesiyle ve tek tuşla kapatılabilir. |
| 1 | Sesli olay bildirimi | Kullanıcının açtığı bildirimlerde sessiz saatler, tekrar sınırı ve kısa, hassas ayrıntı içermeyen mesajlar. |
| 1 | Hazır güvenlik ve Evrim bayrakları | Her özelliği ayrı devreye alma kontrolü ve geri alma planı; Owner doğrulanmadan kalıcı yama veya hafıza değişikliği yok. |
| 2 · Görüş ve hafıza | Ekran ve OCR | Kullanıcının seçtiği pencereyi bir kez, yerel modelle incele. |
| 2 | Kamera | Açık izinle tek kare, görünür gösterge, kayıt kapalı; önizleme sonrası iptal edilebilir. |
| 2 | Belgeler ve kod | Seçilmiş klasör, atlanacak yollar, dosya kotası ve kaynak alıntısı; tüm disk otomatik indekslenmez. |
| 2 | Dinamik 3B | Önce kullanıcının seçtiği, boyutu sınırlı yerel GLB; sonra salt okunur sistem ve veri görselleştirmesi. |
| 3 · İş istasyonu | OS kontrolleri | Önce durum okuma; değişiklikler ayrı izinli ve önceki değer geri yüklenebilir. |
| 3 | Geliştirici yardımcısı | Yetkili depoda hata analizi, test taslağı ve diff; izole koşu, otomatik birleştirme yok. |
| 3 | Web ve veri | İzinli sayfalardan bilgi ve yerel CSV; form göndermek kullanım kapsamından ayrı onay ister. |
| 3 | Kurallar ve zamanlama | Önce yerel bildirim; saat dilimi, durdurma ve aynı olayın iki kez çalışmaması doğrulanır. |
| 4 · Üretkenlik | Takvim | Önce seçilmiş yerel .ics üzerinden salt okunur günlük özet ve çakışma; yazma ve uzak hesaplar ayrı aşama. |
| 4 | E-posta ve mesaj köprüsü | Seçilen iletiden özet ve taslak; gönderimden önce alıcı ve son içerik onayı. İlk uzak köprü yalnızca izinli durum sorgusu. |
| 4 | Notlar ve görevler | Yerel Markdown görev taslağı ve kaynak bağlantısı; kullanıcı görmeden senkronize edilmez. |
| 4 | Medya | AURA konuşurken isteğe bağlı ses kısma; kesilme ve kapanmada önceki düzeyi geri yükle. |
| 5 · Orkestrasyon | Model yönlendirme | Kurulu yerel modellerin kabiliyet ve hazır olma durumuyla yönlendirme; bulut kapalı. |
| 5 | Paralel işler | Sınırlı sayıda salt okunur alt iş, açık veri kapsamları ve ortak iptal. |
| 5 | IoT | İlk olarak izinli sensörlerin durumu; fiziksel cihaz komutları ayrı cihaz/eylem yetkisi ister. |
| 5 | Ağ görünümü | Yalnızca sahibinin yetkilendirdiği ağdan pasif envanter ve topoloji görünümü; izinsiz ağ erişimi yok. |
| 6 · Sağlamlaştırma | Biyometri | Varsayılan kapalı, yerel veri ve silme kontrolü; canlılık ölçümleri yapılmadan güvenlik iddiası yok. Passkey’in yerini almaz. |
| 6 | Mobil erişim | Yetkili cihazlarda özel şifreli bağlantı, kısa ömürlü oturum ve iptal; doğrudan açık internet erişimi yok. |
| 6 | Eklenti kurulum sihirbazı | İzin ve bütünlük raporu; güvenilmeyen kod otomatik çalıştırılmaz, aktivasyon ayrı Owner onayı ister. |
| 6 | Windows paketi | Temiz makinede sabit sürümlü kurulum ve sağlık kontrolü; veri taşıma, yedekleme ve geri yükleme ayrı doğrulanır. |

İlk dilim yalnızca ekrandaki 3B sahnenin görüntüleme kontrollerine yerel Türkçe ifade desteği ekler. Bir cihaz komutu değildir; taslak ses metninden kendiliğinden çalışmaz ve eklenti veya kalıcı veri oluşturmaz. Gerçek ajanda verisi bağlanmadan “bugün ne yapacağım?” için kayıt uydurulmaz.

Yerel modelle niyet önizlemesi, Ollama çalışan kurulumda `AURA_SEMANTIC_INTENT_REVIEW_ENABLED=1` ile ayrıca etkinleştirilir. Yalnızca açıkça seçilen komut taslağı, sayısal döngü adresindeki Ollama'ya gönderilir. Öneri bir yetki veya eylem değildir. Üç kategori ve bilinmiyor dışında model çıktısı gösterilmez.

Windows kabulü: Ses panelindeki hazırlık kontrolü mikrofonu açmadan Piper yapılandırmasını ve sherpa-onnx durumunu gösterir. Kurulum bayrağı `AURA_NIRVANA_VOICE_ENABLED` olup model lisansı ile ayrı KWS/ASR dosyalarını da ister. Bayrağı, mikrofon iznini veya lisans kabulünü otomatik açmayın. Ayrı oturum onayından sonra bir doğru uyandırma ve benzer ama yanlış ifadeler denenmeli, metnin kendiliğinden gönderilmediği doğrulanmalı ve oturum kapatılınca mikrofon bırakılmalı. Yerel Türkçe Piper için örnek cümlede gerçek ses çıkışı ve ilk/sıcak gecikme ölçümü, yapılandırma kontrolünden ayrı raporlanır.

Evrim panelindeki güvenli hazırlık kartı cihaz, yüz doğrulama ve kod taslağı yapılandırmasını yalnızca yerel Owner'a raporlar. “Yapılandırılmış” ifadesi izin, bir sensör ölçümü, biyometrik geçerlik veya başarılı canlı bağlantı demek değildir. Kamera açılmaz, broker aranmaz, mevcut yetkilendirme akışı değişmez. Fiziksel veya kalıcı bir işlem için ilgili ayrı onay ve geri alma denemesi gerekir.

Aşama 2'nin ilk bağımsız dilimi: Belgeler paneli yalnızca tek seferde açıkça seçilen bir UTF-8 TXT/Markdown/CSV/TSV dosyasını ve ilk sınırlı satırlarını tarayıcı belleğinde gösterir. İkinci “yerelde aç” tıklamasından önce içeriği okumaz. Arama literaldir, satır numaraları kaynak gösterimidir ve hiçbir içerik Core'a, modele, kalıcı kayda veya ağa gitmez. PDF/ofis ayrıştırma, klasör indeksleme ve model destekli yanıt henüz bu dilimde yoktur.

Görüntü panelindeki tek kare önizlemesi her kullanımdan önce ayrı onay ve tarayıcı pencere seçimi ister. Türü doğrulanmamış kaynak, tam ekran ve tarayıcı sekmesi seçimi iptal edilir; ses talep edilmez ve yakalama akışı tek kareden sonra kapatılır. Bu dilim yalnızca yerel önizleme sağlar: OCR, görsel model analizi, uzaktan aktarım ve otomatik yakalama içermez.

Aşama 3 zaman kuralı taslağı, açıkça seçilen Berlin, İstanbul veya UTC saat diliminde günlük, hafta içi ve haftalık örnekleri önizler. En fazla 35 gün içinden beş tarih gösterilir. İleri saat değişimindeki olmayan yerel saatler atlanır; geri geçişte yinelenen bir saat yalnızca ilk oluşumuyla hesaplanır. Bu kart görevi kaydetmez, zamanlayıcı kurmaz ve işletim sistemi, takvim veya bildirim servislerine bağlanmaz.

Aşama 3 geliştirici araçlarındaki yerel yama incelemesi yalnızca açıkça seçilen tek bir UTF-8 `.diff` veya `.patch` dosyasının birleştirilmiş metin değişikliklerini özetler. Yama içindeki kaynak satırlarını, değişen satır sayılarını ve elle inceleme listesini gösterir. Dosya seçiminden sonra ayrı bir okuma tıklaması gerekir; referans verilen yollar açılmaz, içerik kaydedilmez veya aktarılmaz, yama uygulanmaz ve test çalıştırılmaz. Bu araç bir inceleme yardımcı aracı, kodlama otopilotu veya güvenlik tarayıcısı değildir.

Zaman kuralı önizlemesindeki isteğe bağlı simülasyon ilk zamanı yeniden işleyip yinelenen tetiklemenin atlanacağını gösterir. Duraklatma örneği seçiliyse sonraki denemelerin tamamı engellenmiş olarak işaretlenir. Bu hesaplama yalnızca mevcut önizlemeyi kullanır; gerçek tetikleme, bildirim, durum kaydı veya zamanlayıcı yoktur.

Aşama 4 yerel takvim önizlemesi, ayrı bir açma tıklamasından sonra açıkça seçilen tek bir UTF-8 `.ics` dosyasındaki sınırlı sayıda tek seferlik UTC veya tüm gün etkinliğini tarayıcı belleğinde gösterir. Tüm gün etkinliğinde bitiş tarihi dahil değildir. Desteklenmeyen zaman biçimleri, yineleme, iptal, eksik alan ve yinelenen kimlikler önizlemeye alınmaz; atlananların sayısı gösterilir. Alarm, bağlantı, ek ve katılımcı bilgisi kullanılmaz. Sunucuya veri gönderilmez; hesap bağlantısı, senkronizasyon, davet ve kalıcı kayıt yoktur.

Yerel takvim önizlemesindeki isteğe bağlı saat çakışması kontrolü aynı dosyadaki saatli UTC etkinliklerini karşılaştırır ve kesişim aralıklarıyla kaynak satırlarını gösterir. Birinin bitişi diğerinin başlangıcına eşitse çakışma yoktur. Tüm gün ve desteklenmeyen etkinlikler dahil edilmez. Sonuçta en fazla 30 çift gösterilir; bu bir canlı müsaitlik kontrolü veya yeniden planlama işlemi değildir.

E-posta yanıtı önizlemesi yalnızca iki kurgusal metin kullanır. Kaynak satırlarıyla kısa özet gösterir ve elle seçilen yanıt biçimine göre düzenlenebilir bir taslak hazırlar. Taslak yalnızca panel belleğinde tutulur; hesap, posta kutusu, alıcı, gönderim, kalıcı kayıt veya model bağlantısı yoktur. Gerçek e-posta gönderimi için gereken ayrı kullanıcı onayı değişmez.

Not görevleri önizlemesi, elle yapıştırılan Markdown veya yerleşik örnekte açıkça işaretlenmiş tamamlanmamış kutuları özgün satır numaralarıyla gösterir. Tamamlanmış, alıntılanmış, kod bloğundaki ve yorum satırlarındaki örnekler dışarıda kalır. Notlar taranmaz, görev uydurulmaz ve hiçbir kayıt, ses çözme, yazma veya senkronizasyon yapılmaz.

Arka plan sesini kısma kartı, seçilen kurgusal konuşma aralıkları ve kısma seviyesi için geçişleri görselleştirir. Art arda konuşmada yükselme kesilirse yeni geçiş mevcut seviyeden başlar. Bu simülasyon ses çalmaz, mikrofon kullanmaz ve Spotify’a veya işletim sistemi ses ayarlarına dokunmaz.

Kamera/3B hattının ilk dilimi, açık 3B modelde elle etkinleştirilen el hareketi örneğidir. Kurgusal parmak konumları bir parçayı seçmeyi dener ve modeli sınırlı döndürür; takip kaybından sonraki istemsiz hareket uygulanmaz. Kamerayı açmaz, gerçek el takibi, yakınlaştırma, kimlik veya izin onayı sağlamaz. Normal işaretçi ve düğme kontrolleri değişmez.

3B paneldeki yerel kamera önizlemesi yalnızca güvenli, üst düzey loopback oturumunda ve elle açılır. Ses talep etmez; görüntü kamera panelinin dışına aktarılmaz. Kullanıcı durdurduğunda, sekme görünmez olduğunda, sayfadan ayrıldığında veya sahne kapandığında akış serbest bırakılır. Geç gelen akış da durdurulur. Bu dilim el tanıma veya biyometrik doğrulama yapmaz.

İki elle yakınlaştırma örneği, kurgusal el konumlarından dengeli bir başlangıç mesafesi alır; küçük titreşimleri yok sayar, hareketi sınırlar ve takip kaybından sonra yeniden kalibrasyon ister. Kamera ve model dosyası kullanılmaz; klavyeyle erişilebilir yakınlaştırma ve uzaklaştırma düğmeleri de vardır.

Kamera/3B için yerel el işareti veri sınırı, küçük ve zaman sıralı paketlerden yalnızca gereken iki parmak koordinatını alır. Düşük güven, geçersiz sıra veya takip boşluğu hareketi keser. Şimdilik örnek veri bağlıdır; canlı model, kamera işleme veya yetki bağlantısı eklenmez.

Yerel el algılayıcısı oturum sınırı sahne başına tek bir etkin işlem kabul eder. Kareler sıraya dizilmez ve bitince serbest bırakılır; oturum kapanırsa iptal sinyali iletilir, sonradan gelen sonuçlar sahneye ulaşmaz. Bu aşamada bileşen yalnızca sahte algılayıcıyla test edilir; gerçek kamera veya model bağlanmaz.

Yerel model doğrulama kartı, seçilen dosyanın adını, tam boyutunu ve SHA-256 değerini [MediaPipe Hand Landmarker Full v1](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/tree/74806d5014cdd5bd6ce94a80a0e4e93ae4cf2f9b) ile karşılaştırır. Geliştirmede [Google'ın sürüm 1 model dosyasının](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) baytları doğrulandı. Dosya AURA ile dağıtılmaz, kendi kendine indirilmez veya çalıştırılmaz; kart sadece doğrulama yapar.

Model yönlendirme önizlemesinde kurgusal sohbet, kod ve görsel işlere uygun ve hazır bir yerel model seçilir. Uzman yoksa yalnızca aynı yeteneğe sahip genel yerel model düşünülebilir; uygun model yoksa buluta geçilmez. Henüz kurulu modeller okunmaz, görev çalıştırılmaz veya sağlayıcıya istek gönderilmez.

MediaPipe Tasks'ın [paket gizlilik notu](https://www.npmjs.com/package/@mediapipe/tasks-vision), yerel girdi işleme yanında kullanım ve performans ölçümlerinin Google'a gönderilebildiğini belirtir. Bu bağımlılık, çevrimdışı çalışması ve ağ çıkışı yapmadığı doğrulanana kadar kamera akışına eklenmez.

Paralel yerel arama örneği, iki sabit kurgusal notu ayrı tarayıcı iş parçacıklarında arar ve kaynak satırlarını gösterir. İptal, metni değiştirme veya paneli kapatma her iki işlemi de durdurur. Gerçek dosya, web, model, dış araç veya kalıcı kayıt kullanılmaz.

Cihaz envanteri kartı, yalnızca iki kurgusal envanterin bağlantı gruplarını ve değişikliklerini gösterir. Son listede yer almayan bir cihazın çevrimdışı olduğu varsayılmaz. Gerçek ağ trafiği, tarama, IP/MAC adresi, cihaz komutu veya hesap bağlantısı kullanılmaz.

Eklenti bildirimi önizlemesi, elle seçilen JSON dosyasında AURA çekirdeğinin bildirim alanlarına karşılık gelen kimlik, sürüm, yetenek ve izin beyanını listeler. SHA-256 yalnızca seçilen bildirim dosyasının parmak izidir; yayıncı, imza, eklenti paketi veya izin doğrulaması değildir. Başka alanlar yorumlanmaz; hiçbir dosya çalıştırılmaz, indirilmez veya kurulmaz.

Windows paket hazırlığı için `python scripts/check_windows_bundle_inputs.py` salt okunur depo girdisi raporunu üretir. PostgreSQL ve Qdrant imajları değişmez SHA-256 özeti içermediğinde veya bağımlılık kilit dosyaları yoksa başarısız döner. Mevcut üretim tanımında `latest`, temel tanımda değişebilen sürüm etiketleri bulunmaktadır; rapor bunları hazır saymaz. İmaj indirme veya kurulum yapmaz; çevrimdışı paketlerin bütünlüğü ve temiz Windows kabulü ayrı kalır.

`version_lock/windows-data-services.baseline-candidate.json` mevcut temel Compose sürümlerinin Docker Registry v2 kaynaklı `linux/amd64` imaj indeks ve platform bildirim özetlerini saklar. Her iki bildirim için indirilen JSON baytlarının SHA-256 sonucu kayıt defterinin `Docker-Content-Digest` başlığıyla, platform özeti de üst indeksle eşleştirildi. İmaj katmanları indirilmedi. Bu tarihsel kurulum adayı, daha yeni sürüm adaylarının yerine geçmez; güvenlik, geri yükleme, çevrimdışı paket ve temiz Windows kabulü yapılmadan üretime hazır sayılmaz. Compose dosyaları değiştirilmedi.

Açık 3B görünüm artık “modeli biraz yakınlaştır”, “evi uzaklaştırır mısın?” ve “motoru sola döndür” gibi kesin Türkçe komutları mevcut yerel görünüm kontrollerine bağlar. Yalnızca açık sahne etkilenir; fiziksel kamera, sistem ve izinler değişmez. Metin kullanıcı tarafından gönderilmeden işlem yapılmaz, fare ve düğme seçenekleri korunur.

Windows için tek adım: `scripts/Verify-AURA.bat` dosyasına çift tıkla. Python 3 ve mevcut Node.js 22+ ile sürüm bütünlüğünü, seçili çevrimdışı arayüz testlerini ve kurulum girdilerini tek ekranda toplar. Bağımlılık yüklemez, hizmet başlatmaz, mikrofon/kamera açmaz, passkey istemez. Makine tarafından okunur özet için depoda `py -3 -B scripts/verify_aura_windows.py --json` kullanılır. Cihaz, passkey, gerçek yerel model ve temiz Windows kurulumunun ayrı adımları “doğrulanmadı” olarak listelenir; otomatik testler geçse bile canlı kabul sayılmaz.

Windows CI aynı giriş noktasını `scripts\Verify-AURA.bat --json` ile etkileşimsiz çalıştırır. Sürüm ve arayüz kontrolleri atlanır veya başarısız olursa CI durur. Bilinen paket engeli ayrı durum olarak kalır ve gerçek Windows donanım kabulü işaretlenmez.

Yerel kamera paneli artık kullanıcı düğmeye bastığında, açık kameradan tek bir kareyi mevcut Owner izinli OCR yoluyla okuyabilir. Kare en uzun kenarda 960 piksele küçültülür; kamerayı durdurmak veya paneli kapatmak bekleyen sonucu iptal eder ve paneldeki metni temizler. Kamera görüntüsü dosyaya kaydedilmez; bu akış el takibi veya kimlik doğrulama değildir.

Pencere önizlemesi artık ayrı bir “Önizlemedeki metni yerelde oku” işlemi sunar. Kullanıcı yalnızca önizlediği tek kareyi mevcut yerel ve Owner izinli OCR hattına gönderebilir; yeniden ekran yakalanmaz ve kaynak tek kare alındığında durdurulur. Sonuç ayrı olarak gösterilir, komut değildir ve kayıt edilmez. Sekme gizlenir veya kare temizlenirse bekleyen yanıt yok sayılır.

Yerel ses hazırlığı kartında, yapılandırılmış yerel Türkçe Piper için elle başlatılan sessiz kıyaslama üç sabit örneği mevcut yetkili ses üretim yoluyla işler. İlk isteğin ve sonraki isteklerin yanıt sürelerini ayrı gösterir; ses çalmaz, mikrofon açmaz ve çıktı saklamaz. İlk istek modeli baştan yüklemekle aynı şey değildir; Windows'ta gerçek ses çıkışı ve uyandırma ölçümlerini karşılamaz.

Sesli olay bildirimleri etkinse, kısacık bekleme süresinde sıraya alınan bildirim artık yeni olay gelmese de bir kez yeniden değerlendirilir. Süresi bitmiş, onayı artık gerekmeyen veya sessiz saatlere sarkan bir bildirim ses üretimi sonrasında dahi çalınmaz. Yerel açık oturum tercihi, sessiz saat ve izin kapıları değişmez.

“Bugün ne yapacağım?” ve “sistem durumunu göster” gibi kesin Türkçe ifadeler gönderildiğinde ilgili yerel paneli açar ve genel bir görev başlatmaz. Takvim paneli açılınca dosya okunmaz; kullanıcı yerel .ics dosyasını ayrıca seçer ve açar. Modelin gündem yorumu da yalnızca ayrı düğmeyle aynı panele geçiş önerir, takvim veya hesap yetkisi vermez.

Yerel belge dizinine, ayrı “karşılaştırmaya ekle” seçimiyle Word, Excel ve PDF dahil edilebilir. Sonuçlar sırasıyla paragraf, çalışma sayfası/hücre ve PDF sayfa konumunu gösterir. Excel formülleri dışarıda kalır. Çıkarılmış içerik sınırı 256 KB/belge ve 512 KB/toplamdır; belge çıkarılınca sonuçlar yeniden hesaplanır. Ağ, klasör taraması ve kalıcı hafıza yazımı yoktur.

### 3B çalışma alanı düzeni

[Huw Prosser’ın mimari notu](https://buymeacoffee.com/huwprosser/mk4-architecture-building-iron-man-jarvis-irl) ekran ve görüntü işleme işlevlerini ayrı tutuyor; [bağlama göre açılan yetenek kartları](https://buymeacoffee.com/huwprosser/giving-jarvis-skills) bunları yalnızca gerektiğinde görünür yapıyor. [Jarvis-Vision](https://github.com/duybeobn1/Jarvis-Vision), görsel sahne ile etkinleştirilmiş el kontrolünü aynı çalışma alanında tutan ikinci bir referans. Bu kaynaklar tasarım ilkeleri için kullanıldı, kodları kopyalanmadı.

AURA’da 3B model ana alanda kalır; standart döndürme, yakınlaştırma ve parça düğmeleri fare/klavye ile kullanılabilir. Kamera ve el kontrolü ayrı, isteğe bağlı bir panelde açılır. Paneli açmak kamerayı açmaz; paneli, sahneyi veya tarayıcı görünümünü kapatmak oturumu durdurur. Kamerasız el modeli testinin sonucu, canlı hareket sonucundan ayrı gösterilir.
