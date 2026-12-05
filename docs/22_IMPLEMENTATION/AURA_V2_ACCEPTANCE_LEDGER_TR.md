# AURA V2 kabul kaydı

Bu kayıt 117 V1 yeteneğini değiştirmez. “Plan”, “otomatik kanıt” ve “Windows canlı kabulü” farklı durumlardır. Her dilimde kaynak/lisans, mevcut bileşen, PR/commit, test ortamı, güvenlik sınırı, ölçüm ve geri alma yolu kaydedilir. Mevcut çalışma tabanı PR #290 `90c31d5`; main'e uygulama bu kaydın kapsamında değildir.

| Öncelik / kapsam | Kabul koşulu | Son canlı durum |
|---|---|---|
| P0, kararlılık ve sürüm | Güncel main ve adayın kesin SHA'sı, temiz diff, test, üretim derlemesi ve Final Release Lock; Win güvenli varsayılanları korunur | PR 290: mavi ev fareyle döndü; parçalar ayrıldı/birleşti. Porsche'nin araştırma adımı geçmedi; bunlar ayrı sonuçlar. |
| P1, 1.1 Görsel kimlik | Özgün katmanlı Core, kontrollü parçacıklar ve cam paneller; sade dinamik yerleşim, tema, reduced-motion ve düşük donanım modu | V2 plan |
| P1, 1.2 Bağlamsal HUD | Bekleme/dinleme/düşünme/konuşma/görüş/mühendislik/araştırma/kodlama/güvenlik/evrim/sistem durumları gerçek olaylara bağlı; gerçekleşmeyen işlem animasyonu yok | V2 plan |
| P1, 1.3 Spatial Desktop | İki monitörde konum ve ölçek, sahne imleci ve ayrı çalışma alanları; panel yaşam döngüsü, modlar ve performans ölçümü | El kontrolü çalıştı ama takıldı; fare açık veya kapalı el modunda akıcı kaldı. Yeni imleç Windows'ta doğrulanmadı. |
| P1, 2.1 Camera-to-3D | Üç veya daha fazla açılı kalibre örnek; referans yoksa kesin ölçü iddiası yok; yerel yeniden oluşturma, geometri/doku doğrulaması | Plan |
| P1, 2.2–2.3 Engineering Studio | Parametrik örnekte +10 cm revizyon, ölçü/kesit, montaj/çarpışma, geçmiş/geri al, format tur testi; fiziksel baskı ayrı onay | GLB önizleme tabanı var; CAD ve üretim doğrulaması yok |
| P1, 5 Nirvana Voice | ≥30 Türkçe örnek; sıcak/soğuk ilk metin, ilk token, ilk ses, E2E, araya girme, WER, RTF, CPU/RAM/VRAM; ayrı wake-word ve yanlış tetik ölçümü | Yeni adayda canlı kabul bekliyor |
| P1, 3 ve 6 Evolution + DOT | Yasal kamu kaynağı → tekrarları önleme → yetenek açığı/lisans → izole kod/test → gerçek PR ve Owner onayı; Observatory gerçek durum; kalıcı görev ve izinli savunmacı recovery | Uzaktaki kurulumda otomatik araştırma/uygulama doğrulanmadı |
| P2, 4 Başlatma ve biyometri | Gerçek bütünlük durumları; açık kamera izni; yerel kayıt ve silme; liveness ayrı; Passkey ve şifreli oturum korunur; isteğe bağlı ses tanıma ayrı | Plan; el hareketi kimlik doğrulamaz |
| P3, 8.1–8.2 Görsel zekâ ve projeler | İzinli yerel görsel, iki proje arasında veri/bağlam yalıtımı, kaynak ve erişim kontrolü | Plan |
| P3, 8.3–8.4 Digital Twin ve bilgi grafiği | Zararsız mekanik örnek, belgelenmiş varsayımlar, deterministik montaj/çarpışma; kaynak düzeltme/silme/dışa aktarma | Plan |
| P3, 8.5–8.6 Creative Studio ve sistem farkındalığı | Yerel bir gerçek iş akışı (örn. bağımsız nesne seçme ve yeniden aydınlatma); ölçülebilir kaynak göstergeleri, sensör yoksa açık bildirim | Basit ışık demosu V2 kabulü değildir |
| P4, 7 Çoklu cihaz | Tek Core, iki izinli istemcide kesintisiz görev bağlamı; kısa ömürlü oturum ve iptal; doğrudan internet erişimi yok; Apple kısıt/maliyet ayrı | Plan |

## El kontrolü ilk dilim

- Aynı mavi evi, kamera ve görüntü ayarlarıyla açık/kapalı el takibinde karşılaştır. Açık elde pasif imleç, üç uygun kapanış örneğinde tutma, hareket sırasında görsel geri bildirim ve açık elde bırakma beklenir. Fare/işletim sistemi kontrolü değişmez.
- Kadrajdan çıkma, iki el belirsizliği, izin kaybı ve panel kapanışında imleç/motion durur; yeniden yakalama eski hareketi uygulamaz. Sessiz kamera takibi ve kayıt yok.
- Canlı ölçüm için çıkarım aralığı ile sahne kare süresini ayır; onaylı ayarda 20 tut/bırak denemesi, algı kayıpları ve yanlış tetik sayısı. İlk hedef 20 denemede sıfır yanlış etkileşim; performans iyileşmesi gerçek Windows A/B olmadan kabul edilmez.
- Referans: [Huw Prosser'ın JARVIS profili](https://github.com/huwprosser), [bağımsız etkileşim örneği](https://github.com/jaredrhod/barehands). İlgili Huw videosu doğrulanmadı; tasarım ve kod özgün.

## Sesli tasarım referans iş akışları

- İlk dilim: Görev alanına yazılan veya incelenmiş ses taslağından eklenen “Bir masa lambası tasarla”, “modeli yüzde 20 büyüt”, “rengini mavi yap”, “geri al”, “yinele”; yerel düzenlenebilir model ve GLB. Fiziksel ölçek, elektrik, canlı mikrofon ve üretime hazır çıktı iddiası yok.
- Sonraki kabul: seçilen tek pencere/dosya ile izinli masaüstü ve yerel dosya kullanımı; 2B referanstan 3B taslak, isteğe bağlı Blender bağlantısı, GLB/STL turu; izole oynanabilir zararsız oyun; seçilen görselden ürün ilanı ve sunum taslağı; sipariş/rezervasyon hazırlığı; seçilen belge üzerinde değişiklik önerisi ve fark önizlemesi.
- Dış paylaşım, dosya yükleme, ilan yayımlama, ödeme, rezervasyon ve hukuki taahhüt geliştirme ya da önizleme ile aynı yetki değildir. Uygulama adımları ayrıca yetkilendirilir.

- STL format dilimi: lamba örneğinin düzenlenmiş birleşik geometrisi yerelde ikili STL olarak çıkarılır; yeniden içe alma ile üç eksendeki boyut korunumu otomatik test edilir. Dosyada fiziksel birim, renk veya baskı doğrulaması yoktur. Diğer modeller ve Blender bağlantısı bu dilim kapsamında değildir.
- 2B çizimden rölyef: iki yerel konturdan biri Türkçe komutla seçilir; aynı noktalardan SVG ve üç katmanlı dekoratif geometri üretilir. Görsel dosyadan yeniden oluşturma, Blender ve üretim doğrulaması kapsam dışıdır.

## Birleşik V2 test adayı (yalnızca ayrı kurulum)

- #304 tabanında #297 (HUD durumu ve hareket azaltma), #296 (Türkçe sentetik ses ölçümü), #300 (salt okunur evrim kanıtı), #302 (yerel belge farkı) ve #303 (yerel oyun) birlikte derlenir ve test edilir. Main ve çalışan kurulum değişmez; bu aday sürüm onayı değildir.
- Windows kabul sırası: mavi evde önce fare, sonra kamera ve ayrıca el kontrolü; kadrajdan çıkıp geri girerek eski hareketin yeniden uygulanmadığını kontrol et. Ardından hareket azaltma etkinken HUD durumu değişikliklerini ve ses açıkça başlatıldıktan sonra Türkçe komutları dene. Bunlar otomatik test diye kaydedilmez.
- Bağımsız çalışma alanı kontrolü: yerel lambayı oluştur, düzenle, geri al ve GLB/STL'yi yeniden aç; yalnız seçili test metni için fark al; oyun kontrollerinin odağı dışarıda yakalamadığını doğrula. Kamera, mikrofon ve Passkey kabulü kullanıcı hazır olana kadar ayrı bekler.
- El yakalama maliyeti: etkin el oturumunda tek sınırlı çizim yüzeyi kullanılır; her kare sonrası pikseller temizlenir, oturum durunca yüzey bırakılır. Sentetik seri tekrar kullanımını ve temizliği doğrular. Windows mavi ev karşılaştırmasında aynı kamera ile örnekler arası p95 ve tutma akıcılığı yeniden ölçülmeli; burada gerçek hızlanma doğrulanmadı.
- El yakalama aralığı: seri çalışan yerel takip hızlı sonuçlarla kademeli olarak daha sık örnek alır; yavaş veya reddedilen sonuçlarda geri çekilir. Tek seferde bir çıkarım ve eski sonuçların reddi korunur. Sentetik seri ve sahne giriş bağlantısı otomatik doğrulanır; Windows mavi ev karşılaştırmasının aralık p95, yanlış tutma ve algı kayıpları bekliyor.
- Kamera teşhisinde kare hazırlama p95, yerel takip/sonuç işleme p95, ölçülen sonuç aralığı ve hedef örnekleme aralığı ayrıdır. Bu değerler FPS, GPU gecikmesi veya elden ekrana gecikme değildir. Oturum kapandığında silinir. Mavi evde Windows canlı karşılaştırması bekler.
- Sabit tutuşta küçük takip sıçramaları sahneyi döndürmez. Yavaş fakat aynı yöne ilerleyen hareket kaybolmaz; imleç güncellenir, el kaybolduğunda önceki yön başlangıcı sıfırlanır. Sentetik seri doğrulandı; gerçek mavi ev sabit tutuşu ve ağır/yavaş sürükleme kabulü bekler.

## Güncel birleşik aday: ayrı kurulumda canlı doğrulama

Temel #317: etkin el oturumunda kare hazırlama/çıkarım ayrımı ve sabit tutuş filtresi. #319 ile Türkçe ses metnini düzeltme ve beklemeyi iptal etme; #316 ile oyuncak robot/abajur ve dışa aktarma; #312 ile klavye sekmeleri; #318 ile yerel belge farkı/kopyası ve kaynak bağlamı birlikte. #305/#306/#309 bu adaya dahil değildir. Ana kurulum değişmez.

1. Mavi evi fareyle döndür. Kamerayı ve el kontrolünü ayrı aç. Sabit tutuş, yavaş sürükleme, bırakma, kadrajdan çıkıp dönme ve fareyi tekrar dene. Sonuç aralığı ile hedef aralığı birbirine karıştırma.
2. Türkçe kısa bir komut kaydet; gerekirse metni düzelt ve yalnızca görev taslağına ekle. Gönderince oyuncak robotu göster; renk veya ölçek değiştir, geri al, GLB'yi yeniden aç. Ayrı kayıtta metin beklemeyi iptal et ve geç taslağın gelmediğini doğrula.
3. Ayrı bir test TXT dosyasında kaynak bağlamını aç, farkı denetle ve ayrı kopya indir. Klavyeyle panel sekmelerini kontrol et. Bu canlı adımların kabulü henüz yapılmadı; sentetik bileşim testi gerçek mikrofon, kamera veya ekran okuyucu sonucu değildir.

### El kontrolü sonuç dağılımı (ayrı taslak)
- Yerel kamera ve el kontrolü kullanıcı tarafından başlatıldığında zamanlama paneli, son 120 işlenmiş karede seçili mod için uygun el gözlemi, hazır kontrol ve sahneye hareket gönderen kareleri ayrı sayar. Aktif kontrolden uygun el bulunamayan kareye geçiş sayısı oturum geneline aittir; yavaş/reddedilen karelerden ayrıdır ve tek başına gecikme ölçümü değildir.
- Canlı Windows kabulü: mavi evde önce sabit tutma, sonra yavaş yana hareket, sonra parmakları ayırmadan eli kadrajdan çıkarma. Hareket sırasında dağılımı ve geçişleri zamanlama değerleriyle karşılaştır; parmakları normal ayırınca doğrudan geçiş artmamalı. Durup yeniden başlatınca ölçüm temiz başlamalı. Kamera veya el verisi kaydedilmez. Fiziksel test bekliyor.
- Takip kesintisi taslağı: kamera aralığı, yavaş sonuç ve algılayıcı hatası ayrı birer sıfırlamadır, işlenmiş boş el karesi olarak sayılmaz. Her iki kontrol modu işlenmiş uygun kare akışı 250 ms durduğunda kalibrasyonunu/çapa noktasını bırakır; bir sonraki hareket tekrar alışma gerektirir. Canlı Windows doğrulamasında tek el ve iki el modlarını ayrı dene; son hareket sonrası kamera donması sonrası sahne sıçramamalı ve sayaçlar yavaş kareleri tespit kaybı diye saymamalı.
- Tekrar kare yakalamasında yerel kontrol, desteklenen tarayıcıda tekrar çıkarım yerine tek yeni-video-karesi geri çağrısını bekler. Zamanında geri çağrı gelmezse sınırlı zamanlayıcı, destek yoksa mevcut aralık kullanılır. Birden fazla işleme kuyruğu oluşmaz; kapatma iki yolu da iptal eder. Windows mavi ev karşılaştırmasında tekrar kare sayısı ve işlenmiş kare aralığı ayrıca ölçülmeli; fiziksel hızlanma henüz doğrulanmadı.
- 3B çizimde motor konumu maliyeti: mavi ev ve diğer motor dışı sahneler artık kare başına altı silindir konumu hesaplamaz; duraklatılmış motorda açı sabitken aynı hesaplanmış pozlar kullanılır. Açıyı elle değiştirince tam poz yeniden hesaplanır. 120 sabit sentetik karede 720 yerine altı poz hesabı, iş sayımıdır; gerçek Windows kare süresi, kamera akıcılığı ve GPU yükü ölçümü değildir.

## El takibi ve Türkçe ses için ayrılmış Windows karşılaştırma adayı

Aynı oturumda iki açık soruyu denemek için #340 (kamera kare bekleme, tutuşu yeniden kurma, gereksiz motor hesabını kaldırma) ve #341 (başarılı yerel Durdur → metin süreleri) birlikte. Ortak taban #322. Bu aday yalnız mevcut ayrı test akışı için; ana kurulum, izinler, model ve kamera varsayılanları değiştirilmez. #342 belge seçimi ve diğer bağımsız taslaklar dahil değil. Bu adımları çalıştırmadan canlı kabul verilmez.

1. Yalnız ayrı D: test kopyasında kesin aday SHA’sını ve bütünlük denetimini doğrula. Canlı kamera ve mikrofon izinleri kullanıcı tarafından o oturumda açıkça verilmeli; otomatik evrim, harici araştırma ve dağıtım bu karşılaştırmada yok.
2. #290’da denenmiş aynı mavi ev, aynı kamera/çözünürlük ve aynı sahnede: önce fareyle döndür; sonra kamerayı ve el kontrolünü ayrı aç. Sabit tutuş, yavaş sürükleme, normal bırakma ve kadrajdan çıkıp dönmeyi tekrar et. Sonuç aralığı ve kopmaları not al; hedef aralık, GPU zamanı ve ekrandaki FPS değildir. İki elli yakınlaştırmada yeniden yakalamada eski hareket uygulanmamalı. Yanlış tutma ve algı kayıplarını ayrı kaydet.
3. Kamerayı durdur. Yerel ses panelinde kıyaslamayı ayrıca aç; karşılaştırılabilir kısa bir Türkçe örnekle biri ilk, diğerleri art arda en az üç başarılı Durdur → metin ölçümü al. İlk örneğin tekil süresini ve gönüllü olarak yalnız sayısal ortanca/aralığı not al; bu yanıt ya da ilk ses süresi değildir. Bir beklemeyi iptal et: örnek sayısı artmamalı. Temizleyince pencere boş görünmeli; ses veya metin içeriği paylaşılmaz.
4. Sonucu “otomatik geçti”, “Windows canlı geçti/başarısız” veya “bekliyor” diye ayrı kaydet. Fare akıcı kalırken el hâlâ takılıyorsa bu aday el akıcılığını geçmiş sayılmaz. Test sonu kamera ve mikrofonu ayrı durdur; ana kurulum/yayın değişmez.
- Ayna görünümü taslağı: kamera açıkken ve el takibi durmuşken isteğe bağlı ters yatay önizleme. Tek-el imleci, seçme ve yatay sürükleme önizlemeyle birlikte yansır; parmak algısı, dikey sürükleme, iki el mesafesi ve OCR pikseli değişmez. Varsayılan aynı. Windows canlı karşılaştırmada mavi evde sağ/sol hareketlerini iki modda ayrı dene; bu özellik hızlanma iddiası değildir. #343 test dalı değişmez.

### Tek el döndürme hassasiyeti
- 3B kamera panelinde İnce / Normal / Geniş ayarı yalnız tek el döndürmesini değiştirir. Normal önceki davranıştır. Ayar aktif el kontrolü sırasında kilitlidir; yalnız bu panel oturumunda tutulur. İmleç, seçim, çimdikleme, iki el yakınlaştırma ve OCR değişmez.
- Test: gerçek yerel el kontrol koduna aynı sentetik iz uygulanır; hassasiyet oranları, sıçrama sınırı ve el kaybından sonra sıfırdan seçim karşılaştırılır. Bu, fiziksel kamera performansı veya Windows akıcılığı ölçümü değildir.
- Görsel yerleşim taslağı: “Sahneye odaklan”, model alanını büyütür ve açık kamera ile inceleme panellerini aşağı alır. Aynı kamera oturumu/izinleri ve model tutuşu korunur; özellik kendi başına kamera açmaz, kapatmaz veya tam ekrana geçmez. Mavi evde fareyle ve açık el kontrolüyle yerleşim değişimini, dar ekranı, klavye odağını ve yeni sahnenin varsayılana dönüşünü canlı doğrula. Canlı Windows veya performans kabulü bekliyor.
- Hafif çizim: kullanıcı 3B araç çubuğundan yalnız çizim tamponunun piksel yoğunluğunu 1× ile sınırlayabilir; varsayılan yüksek yoğunluk korunur ve tekrar tıklayınca geri gelir. 800×500 CSS piksel ve 2× cihaz yoğunluğunda örnek WebGL tamponu 1.225.000 yerine 400.000 piksel işaretler; GPU/FPS ölçümü değildir. Yerleşim, model, dışa aktarma ve kamera ayarları değişmez. Odak görünümü, fare ve kamera ile canlı karşılaştırmayı kullanıcı hazır olduğunda yap.

## Ayrılmış 3B karşılaştırma: çizim yükü ve el girişi

Bu taslak #363 ve #349'un doğrulanmış uçlarını birleştirir. Tek mavi ev oturumunda odak, 1× çizim, ayna ve tek-el hassasiyeti birlikte kullanılabilir. #343 ayrı kamera/ses karşılaştırmasının değişmemiş tabanıdır; bu taslak kurulum veya performans kabulü değildir.

1. Yalnız ayrı D: test kopyasında aynı mavi ev, pencere, ekran ve kamera ile #343 tabanındaki fare/el karşılaştırmasını tekrarla. Kendi izninle önce kamerayı, sonra el kontrolünü aç.
2. Yerleşimi sabit tut; önce fare, sonra tek el ile Hafif çizim kapalı/açık iken aynı hareketi dene. Ekrandaki akıcılığı ve el sonucu aralığını ayrı değerlendir. Bu sırada ayna ve Normal hassasiyeti değiştirme. Çizim seçeneğini değiştirirken kamera/işaretçi oturumu açık kalmalı.
3. Ayrı geçişte sabit çizim ve yerleşim ile, el kontrolü durmuşken İnce veya Geniş seç, sonra tekrar başlat. Bu yalnız dönüş miktarıdır, FPS veya model doğruluğu artışı değildir. Odak görünümünü bağımsız, kamera çalışırken değiştir; açık kontrol paneli kapanmamalı.
4. Test sonunda kamerayı durdur. Yalnız kullanıcı isterse sayı veya gözlemi paylaş; kamera görüntüsü paylaşımı, kaydı veya ana kurulum değişikliği gerekmez.

## Zorunlu Türkçe dil kabulü

- AURA'nın varsayılan ürün, sohbet ve ses dili doğal Türkçedir. İç geliştirme dili, işletim sistemi, tarayıcı dili, model varsayılanları, kaynak alıntısı veya İngilizce girdi bu tercihi değiştirmez. İngilizce, yalnız açık bir kullanıcı isteği veya yetkili açık dil seçimiyle kullanılır. Mevcut geçmiş ve yapılandırma dosyaları dönüştürülmez.
- Her ilgili taslakta HUD, menü, panel, erişilebilir ad, bildirim, durum, boş/izin/hata yolu, ayar, ipucu ve açıklama gerçek girişten gözden geçirilir. Gerekli teknik adlar korunabilir; ne anlama geldikleri Türkçe açıklanır. Yeni Türkçe metin doğal ve doğru yazımlı olmalıdır. Bu denetim PR kabulüne yazılır.
- Ses/komut kabulünde günlük Türkçe, telaffuz, bağlam, kesinti ve 3B/mühendislik/sistem komutları ayrı sınanır. Sentetik veri ve istek metni testleri gerçek model kalitesi değildir. Canlı Windows veya mikrofon gerekli ise adımlar, beklenti ve otomatik kanıt kayda alınır, bağımsız geliştirme sürer.
- İlk uygulama: standart ve akışlı sohbet istekleri Türkçe sunum varsayılanını taşır; ortam değişkeni ve eski `auto` değeri dil değiştirmez. Yerel açık İngilizce tercihi mevcut kimlik doğrulamasıyla sınırlanır. Tek seferlik mikrofon hatalarında dış sağlayıcı/tarayıcı metni yerine Türkçe açıklama gösterilir. Canlı model yanıtı veya ses kalitesi kabulü değildir.

### Astral çekirdek çizim döngüsü
- Gizli sekmede bekleyen çekirdek tuvali karesi iptal edilir ve geri dönünce yeniden çizilir; önceki ses görselleştirme örneği taşınmaz. Kullanıcı sabit halkaları seçmişse ve sistem azaltılmış hareket öneriyorsa yalnız görünüm, boyut veya gerçek durum değiştiğinde yeni kare çizilir. Mikrofon, oynatma ve 3B araçlar etkilenmez. Tuval durumunun görünür ve erişilebilir etiketi Türkçedir.
- Sahte kare sürücüsünde bekleyen kare sayısı ve sekmeye dönüş; gerçek tuval bileşeninde sunucu tarafı görünür ve erişilebilir etiket test edildi. Canlı Windows GPU ve kare süresi ölçülmedi.

### El takibi örnek aralıklarını ayırma

- Yerel kamera ve el kontrolünü ayrı ayrı başlatınca zamanlama bölümünde uygulamanın aldığı/alınamayan örnek sayısı, alınan örnekler arasındaki uygulama saati farkı ve seçilen karelerin video zamanı farkı ayrı görünür. İki aralık da işleyici sonucu reddedilse bile kopyalanan farklı kareleri hesaba katar. Tekrar kare sorgusu ayrı sayılmaya devam eder, video zamanı geriye sıçrarsa o aralık penceresi yeniden başlar. Bunlar kamera FPS'i veya hareketin ekrana ulaştığı an değildir. Görüntü, el noktası ve ham zaman izi kaydedilmez; ölçüm el kontrolü oturumu kapanınca temizlenir.
- Doğrulama: mavi ev karşılaştırmasında aynı kamera/yerleşimle 10 saniye el tutmadan, ardından 10 saniye aynı tek el döndürmesiyle izle. Ölçülen örnek aralığı model sonuç aralığından farklıysa ikisini birbirine karıştırma; tek başına neden veya akıcılık sonucu çıkarma. Oturumu kapattığında değerler sıfırlanmalı. Otomatik testler kapalı düzen ve sentetik zamanları kapsar; gerçek Windows/kamera sonucu bekliyor.

### Aktif el kontrolü kesintilerinin ayrılması
- Aynı yerel oturumda aktif seçim veya yakınlaştırmayı sıfırlayan uygulama olayları ayrı görülür: kareler arası bekleme, yavaş sonuç, örnek alınamaması, yeni sonuç için zaman aşımı, takip hatası. Bir kesinti sonrası yeniden aktif kontrol kurulmadan ikinci sıfırlama sayılmaz. Normal parmak ayırma ve işlenmiş karede uygun el bulunmaması ayrı davranışlardır. Sadece sayılar oturumda tutulur; bu değerler donanım FPS'ini veya neden-sonucu ispatlamaz. El kontrolü kapanınca tanı görünümü temizlenir.
- Doğrulama: mavi evde aktif tutuş ve normal bırakmayı sırayla dene. Tutuş sırasında elini uzaklaştır; “uygun el bulunamadığı kareye geçiş” ile bir zamanlama kesintisi aynı şey değildir. Oturumu kapatıp yeniden açınca eski sayaçların görünmediğini kontrol et. Sentetik olaylar ve gerçek dedektör oturumunun boş/yavaş/aksayan kareleri sınandı; canlı Windows ve kamera akıcılığı bekliyor.

### Canlı sohbet: tanımadan ilk yanıta
- Yalnız açık iki yönlü sesli sohbet oturumunda, kabul edilen metinden ilk boş olmayan yanıt parçasına ve varsa mevcut yerel seslendirme isteğinin başlangıcına kadar tarayıcı süreleri gösterilir. Boş parçalar, kalp atışı, yazılı sohbet ve arka plan bildirimi ölçülmez. Ölçüm iptal, yeni yanıt veya kapanan oturumda görünmez; yeni istek, cihaz izni veya kalıcı kayıt eklenmez.
- Ses olayı yalnız ses oturumu kimliğini taşıdığı için belirli yanıtın oynatılmasını doğrulamaz. Ekrandaki ikinci süre istek başlangıcıdır, duyulan ilk ses değildir. Sahte NDJSON akışıyla gerçek istemci, Türkçe panel ve iptal sınırı otomatik sınanır; canlı Windows ve gerçek ses kabulü bekler.

### Ses oynatma ve kesme
- Yerel Web Audio oynatıcısı, ancak tarayıcı ses tamponunun başlatılmasını kabul edince oynatma durumunu bildirir. Var olan iç ölçüm adı değişmedi; ölçüm, ses olayının tarayıcıya gelişinden tamponun oynatma için kabulüne kadardır. Yanıt kimliğiyle eşleştirilmiş ilk duyulan ses ölçümü değildir.
- Ses kesildiğinde oynatıcı ve görsel ölçüm döngüsü gecikmeden kapanır; eski sesin bitiş olayı yeni sesi temizleyemez. Ses verisi veya tarayıcı oynatması başarısız olursa Türkçe açıklama görünür, metin kalır. Gerçek oynatıcı sınıfı taklit ses donanımıyla sınandı; canlı Windows ve hoparlör doğrulaması bekliyor.

### Seslendirme metninde duraklar

Modelin görünen yanıtı veya sohbet geçmişi değiştirilmeden ses kopyası hazırlanır. Başlıklar, liste maddeleri ve ayrı paragraflar durak alırken satıra sığmadığı için bölünmüş düz yazı birleşir. “Dr.”, “Örn.” gibi bilinen kısaltmalar tek başına cümle sonu sayılmaz; uzun metnin sonu korunur. Tamamlanmamış kod blokları ve ham web adresleri okunmaz. Sesli yanıt ve yeniden oynatma aynı yardımcıyı kullanır. Bu otomatik metin testi; Windows, yerel model telaffuzu ve fiziksel hoparlörde duyulan sonuç doğrulanmadı.

### Türkçe canlı sohbette metin ve seslendirme bekleyişini ayırma

Kabul edilen bir konuşma turunda ilk metne ek olarak, ilk metin ile başarılı yanıt akışının tamamlanması arasındaki süre gösterilir. Ayrı değer ilk seslendirme isteğinden mevcut yerel sunucunun başarılı yanıtına kadar geçen süredir. Yarım akış tamamlanmış sayılmaz; hata, kesme, eski oturum veya susturma geç bir başarı ölçümü üretmez. Susturulan turda metin devam eder, eski ses parçaları yeniden ses açıldığında başlatılmaz. Sayılar yalnız o açık oturumda görünür; yeni istek, cihaz açma veya kayıt yoktur. Bunlar hoparlörden duyulan ilk sesin ölçümü değildir. Yerel akış istemcisi, Türkçe panel ve sıralama otomatik sınandı; canlı Windows ve fiziksel ses doğrulaması bekliyor.

### Astral sistem panelinin pencere içindeki konumu

Kullanıcı panelin içindeki “Panel konumu” seçenekleriyle aynı açık paneli sol veya sağ kenara alabilir. Seçim, panel ve sekme arasında gezinirken bu pencerenin açık çalışma oturumunda korunur; yeniden yüklemede sağ kenardan başlar. İçerik, aktif sekme ve klavye odağı konum değişirken yerinden çıkarılmaz. Dar pencerede panel tam genişlikte açılır; kısa pencerede başlık, sekmeler ve içerik birlikte kaydırılabilir. Bu tek pencere yerleşimidir; bağımsız pencere ya da monitör yönetimi değildir. Konum değiştirmek cihaz, ağ isteği veya kalıcı kayıt başlatmaz. Doğrulamada dar/geniş ve kısa pencerede yön tuşlarıyla konum seçimi, aktif sekmenin korunması ve Escape ile kapanış ayrı gözlenir.

### 3B sahne yalnız gerektiğinde yeniden çizilir

Ev ve benzeri sabit yerel sahneler ilk çizimden sonra boşta kare istemez. Fare, el hareketi, yakınlaştırma, görünüm, boyut veya parça değişikliği çizimi yeniden başlatır; kısa parça geçişinden sonra tam konum çizilir. Duraklatılmış motor ve azaltılmış animasyon da boşta bekleyebilir; kullanıcının çalıştırdığı motor animasyonu görünürken devam eder. Gizli sekmede çizim iptal edilir ve dönüşte geçen gizli süre konuma uygulanmaz. Kamera ve algılama davranışı değişmez. Zamanlayıcı ve gerçek giriş bağlantıları otomatik sınandı; canlı Windows GPU, kare süresi ve el akıcılığı ölçülmedi.

### Açık 3B çizim ölçümü

Kullanıcı isterse mevcut 3B sahnenin çizim işi on saniye örneklenir. Ölçüm ayrıca çizim talep etmez; gerçek çağrıları sayar. Kare sayısı sıfır olabilir, süre örneği yoksa süre “Ölçülemedi” görünür. Ana iş parçacığındaki çizim hazırlığı ve çağrı süresi GPU, kamera FPS'i veya hareket gecikmesi değildir. Son 600 süreyle sınırlıdır; sekme gizlenirse, panel kapanırsa, boyut veya hafif çizim ayarı değişirse yarım ölçüm gösterilmez. Canlı Windows ve gerçek donanım kazancı doğrulanmadı.

### 3B sahnenin klavyeyle yerel denetimi

Klavye odağı açık 3B modeldeyken yön tuşları görünümü iki eksende döndürür; artı/eksi yakınlığı değiştirir, Home açılış görünümüne döner. Tab ve Escape el konulmadan kalır; düzenleyici odakları, modifiye tuşlar ve giriş birleştirme etkilenmez. Aynı sahne dönüşü ve çizim uyandırma yolu kullanılır. Fare ve el kontrolü değişmez; otomatik testler kısayolları ve gerçek Türkçe Vite görünümünü doğruladı. Gerçek tarayıcı odağı, erişilebilirlik yazılımı ve Windows donanımı henüz sınanmadı.

### Türkçe canlı seste tamamlanmamış kaydı ve ses dışı metni ayırma

Yalnız konuşma sonunu algılayan tarayıcı döngüsünün kapattığı güncel kayıt yerel tanımaya gider. Tarayıcı erken kapatırsa veya konuşma modu AURA'nın sesini oynatıyorsa istem dışı kayıt yeni tura gönderilmez. Noktalama, müzik simgeleri ve boş tanıma sonucu taslak, yeni sohbet turu veya başarılı süre ölçümü oluşturmaz; Türkçe harfler ve yalnız sayıdan oluşan geçerli yanıtlar korunur. Her iki yerel tanıma yolu ve eski PCM hata yanıtının oturum sınırı otomatik sınandı. Canlı mikrofon, yankı ve Windows doğrulaması bekliyor.

### Ses taslağında satırları koruma

Yerel ses metni incelenip düzeltilince paragraflar hem Sohbet hem de Görev / 3B taslağında görünür ve düzenlenebilir. Çok satırlı bir bölüm mevcut taslaktan satır sonuyla ayrılır. Ekleme göndermez; Enter veya ayrı gönderme düğmesi eski gönderme yolunu kullanır. Shift + Enter yeni satır ekler; giriş yöntemi onayı veya tuş tekrarı gönderme başlatmaz. Türkçe önizleme ve tuş sınırları otomatik sınandı; canlı Windows ve fiziksel klavye/mikrofon ayrıca doğrulanır.

### Türkçe yerel gezinmenin yazı ve ses eşdeğeri

Sistem durumu, yetenek merkezi, ana ekran ve ajanda için tam Türkçe ifadeler Görev / 3B alanında gösterilir. İfade tek başına girilirse düğme “Yerel kısayolu aç” der; açık gönderim yalnız aynı yerel görünümü açar. Ses incelemesindeki açık kısayol düğmesi aynı gezinme yolunu kullanır. Sohbet metni, birleşik veya olumsuz ifadeler yerel kısayola dönüşmez. Ajanda mevcut yerel önizlemeyi açar; takvim dosyası seçmez veya bağlayıcı yetkisi vermez. Otomatik test gerçek Vite sunucu görünümünü ve kapalı yönlendirme dallarını doğrular; Windows klavye/mikrofon etkileşimi ayrıca bekliyor.

### Ses metninde tek düzeltmeyi geri alma

Kullanıcı açık ses incelemesindeki “Düzeltmeleri karşılaştır” bölümünü açarsa algılanan ve düzenlenen parçalar yerelde gösterilir. İstenilen parça eski algılanan değerine dönerken diğer elle yapılan düzeltmeler korunur. Eski düzenlemeye ait düğme güncel metni değiştirmez. Türkçe harfler, noktalama ve satır sonları karşılaştırmada aynen kalır; uzun metinde parçalı inceleme yerine mevcut düzenleme ve tümünü geri alma seçenekleri korunur. Gönderim, mikrofon, ağ veya kalıcı kayıt başlatmaz. Otomatik örnekler ve gerçek Vite sunucu görünümü sınandı; canlı Windows ve ses algılama doğrulaması bekliyor.
