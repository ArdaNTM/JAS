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

### Yapılandırılmış 3B işlem: yerel oyuncak robot kol açısı

- Mevcut Görev/3B alanına “Sağ kolu 30 derece kaldır” yaz veya düzeltilmiş ses metnini görev taslağına ekleyip gönder. Sadece açık yerel oyuncakta ilgili omuz açısı 0–60 tam derece olur. Taraf belirsizse soru görünür; açık sahne yokluğu ve uygunsuz komutlar yerelde durur. Geri al/yinele korunur.
- Yerel işlem, kararlı parça kimliği ve dereceyle temsil edilir. Görünüm ve dışa aktarma aynı merkezden döndürür; GLB yalnız izinli kimliği taşır. Bu tek eklem işlemi genel CAD, fiziksel güvenlik veya üretim kabulü değildir.
- Otomatik kanıt: düzeltilmiş sentetik ses/yazı eşitliği, belirsizlik ve sınırlar, geçmiş, yerel geometri ve yeniden açılan GLB. Windows mikrofonu ve tarayıcı etkileşimi bekliyor.

- Oyuncak robotun renk, ölçek ve kol durumunu başlık değil, düzenleme geçmişindeki tipli sahne verisi belirler. Bu veri hem önizleme hem GLB için aynı yerel geometri üreticisine gider. Başlık yalnızca gösterim ve parça açıklaması içindir; yalnızca başlık taşıyan eski sahneler desteklenir. Farklı sahne açılınca önceki düzenleme geçmişi temizlenir. Otomatik kapsam: çelişkili eski başlık, iki bağımsız kol, geri al/yinele ve yeniden açılan GLB. Canlı Windows ve mikrofon doğrulaması bekliyor.

### Düzenlenebilir oyuncak robot dosyası

- Boş HUD veya düzenlenebilir oyuncak robot sahnesinde “Düzenlenebilir robot taslağı” açılır. “Taslak dosyasını indir”, o anki tasarım ve en çok 12 geri alma/yineleme kaydını ayrı bir yerel JSON kopyasına yazar. Dosyada sohbet, dosya yolu, ses, komut metni veya ağ konumu yoktur.
- Başka bir oturumda yerel dosyayı seçip Türkçe önizlemeyi kontrol et; yalnız “Bu taslağı aç” onayı etkin tasarım ve geçmişin yerini alır. 8 KB üstü, geçersiz UTF-8, bilinmeyen sürüm/alan ve sınır dışı değer reddedilir. Dosya seçimi ağ isteği yapmaz. Geometri, taşınan tipli durumdan yeniden oluşturulur; tesisat, fiziksel ölçek veya üretim doğrulaması değildir.
- Otomatik kanıt: gerçekten kodlanıp okunan dosya, sabit kol kimlikleri ve açısı, yeniden oluşturulan sahne, geri alma/yineleme, bozuk dosya reddi ve gerçek HUD girişinde Türkçe etiketler. Windows tarayıcısında indirme, yeni oturumda seçme, önizlemede vazgeçme, açık taslağı değiştirme ve yeniden GLB indirme kullanıcı hazır olduğunda doğrulanacak.


### Profesyonel 3B görev kıyası
- [V1 kıyas kaydı](AURA_V2_ENGINEERING_BENCHMARK_TR.md) Türkçe 54 sabit zararsız görevi; kanıt, kabul ve tekrar adımıyla ayırır. Gerçek uygulama modüllerine bağlı on bir çevrimdışı otomatik görev CLI üzerinden çalışır. Kalanlar başarı değildir; üretim girişi/donanım kanıtı bekler. Astra eşdeğerliği, gerçek render/ses veya baskı iddiası yoktur.
- Geometri incelemesi: açık yerel tasarım sahnesinde kullanıcı parça seçip “Seçili parçayı ölç”e basar. Abajur ile açık test yüzeyi farklı sonuç verir (ES-051). Sonuç, sahne veya parça değişince sıfırlanır; görünüm, izin, kamera veya model değişmez. Süre ve çıktı sınırlıdır; komşuluk her yüzey ağında ayrı ve yerel koordinatlarda yaklaşık ölçülür. İki yüzeyin kesişimini, fiziksel ölçeği ve üretime uygunluğu doğrulamaz. Gerçek Windows tarayıcı etkileşimi bekliyor.
- ES-052, bu ayrılmış taslakta yerel JSON kopyasına yazılıp gerçekten yeniden okunan oyuncak robotu ölçer: geçmiş ve iki sabit kol kimliği korunur, uzuvların yüzey ağı incelenir, GLB tekrar açılır ve iki dönüşüm kaynak geometriyle karşılaştırılır. Bu işlem masaüstü tarayıcı, fiziksel üretim, gerçek mikrofon veya Astra eşdeğerliği kabulü değildir.

### Birleşik sahnede parça konumu inceleme
- Yerel 3B tasarımda ilk parça seçildikten sonra “Parçaların konumunu karşılaştır” bölümünden ikinci parça seçilebilir. Eksen başına boşluk, kutular arası en kısa uzaklık ve 0,001 model birimi toleransına göre ayrık / tolerans içinde / örtüşür durumları Türkçe gösterilir. Ayrı gösterme görünümü ve kamera hareketi birleşik ölçüleri değiştirmez; yeni sahnede veya ilk parça değişince ikinci seçim sıfırlanır. Aynı, bulunamayan, belirsiz veya geçersiz sınırlarla sonuç üretilmez. Kutu incelemesi fiziksel ölçü, gerçek yüzey çarpışması veya montaj uygunluğu kanıtı değildir. ES-053 ve gerçek denetleyici sunucu tarafı görünümü test edildi; Windows ve gerçek WebGL etkileşimi bekliyor.

### Üç hizalı görünüşten yaklaşık kutu
- Görüntü stüdyosunda “Üç görünüşten yaklaşık kutu” açılır. Ön, yan ve üst görünüşün referans ve ölçü çizgileri piksel olarak elle girilir. Aynı bilinen uzunluk için her görünüş ayrı kalibre edilir. Eksen başına tekrar ölçüleri, 1 mm veya ortalamanın %2’sinden büyük olan sınırla karşılaştırılır. Tutarsız ölçülerde sonuç yoktur. Tutarlı ölçüler daha büyük değerle yaklaşık çevre kutusunu ve oranlı SVG taslağını verir.
- Kaynak etiketinde elle girilen ve temsili örnek açıkça ayrılır; düzenleme önceki sonucu kaldırır. Görsel, dosya, kamera, ağ veya kalıcı kayıt kullanılmaz. Perspektif düzeltmesi, görünmeyen şekil, üretim ölçüsü ve fiziksel doğruluk bilinmez; yalnızca eksenlerle hizalı görünüşlerin ölçüleri işlenir.
- ES-054 ve gerçek panelin Türkçe Vite sunucu tarafı görünümü doğrulandı. Kullanıcı gerçek ölçü girişi ve Windows tarayıcı etkileşimi ayrıca doğrulanacak.

- Oyuncak robot kol seçimi: “Kolu otuz derece kaldır” komutunda AURA Türkçe seçenek sorar. Kullanıcı düğmeyle veya Görev alanına “sağ kolu/sol kolu” yazarak (ya da önce ses taslağını inceleyip Göreve göndererek) seçer. Açı yalnız aynı açık revizyonda bir kez uygulanır; iptal, yeni görev veya sahne/çalışma alanı değişimi seçimi kaldırır. ES-056 gerçek geometri ve eski revizyon reddini, Vite ise bileşenin seçeneklerini sınar. Canlı Windows ve mikrofon ayrıca doğrulanır.

### Üç görünüş için yerel PNG dayanağı

Kullanıcı, ön/yan/üst görünüşü kendisi seçer. Tek seferde bir yerel PNG önizlemesi açık kalır. İsteğe bağlı tıklamayla özgün piksel konumu okunabilir; nesneyi çevreleyen dikdörtgeni ve aynı düzlemdeki yatay referansı kullanıcı elle belirler. Geçerli ölçüler açık düğmeyle seçili görünüşe aktarılır ve görsel kapatılır. Yalnız piksel değerleri ve kaynak boyutları oturumda kalır; elle düzenleme ilgili kaynak etiketini kaldırır. Dosya adı, pikseller veya yollar saklanmaz/gönderilmez. Perspektif, ölçek ve nesne kimliği çıkarılmaz; görüşlerin hizası ve aynı nesneyi göstermesi kullanıcı varsayımıdır. PNG başlığı, sahte tarayıcı kod çözücüsü, sınır ölçüleri ve gerçek Vite sunucu görünümü sınandı; canlı Windows ve kod çözme/piksel etkileşimi ayrıca doğrulanacak.

### Düzenlenebilir temsili kutu ve yerel GLB

Tutarlı üç görünüşten hesaplanan dış boyutlarla kullanıcı ayrı bir dolu kutu taslağı açabilir. Üç boyutu değiştirip oran çizimini görebilir, ilk ölçülere dönebilir ve açıkça GLB indirebilir. GLB’nin metre cinsinden ağ boyutu yerel okuyucuyla ölçüldü (ES-057); kaynak PNG, piksel koordinatları ve ölçüm geçmişi dosyaya eklenmez. Yeni ölçüm ya da panelin kapanması taslağı bırakır. Bu gerçek şekil, üretim ölçüsü veya baskı doğruluğu değildir; canlı Windows ve tarayıcı indirmesi ayrıca doğrulanır.

### Düzenlenebilir temsili kutu dosyası
- Yerel JSON v1 yalnız üç milimetre boyutunu saklar; PNG, yol veya kaynak ölçüleri aktarılmaz. İndirilen taslak üç görünüşü yeniden hesaplamadan açılabilir. Kullanıcı dosyadaki boyutları görüp “Dosyadaki boyutları düzenleyiciye al” dediğinde çalışma kopyası değişir. Geçersiz, eski/gelecek sürüm veya 1.024 bayttan büyük dosya düzenleyiciyi değiştirmez. Gerçek File → düzenlenebilir taslak → yeni ağ ölçümü ES-058 ile doğrulandı; gerçek Windows seçici ve indirme bekliyor.

### Temsili kaide ve kutu yerleşimi

Açık yerel kutu taslağında isteğe bağlı kaide genişliği, derinliği, X/Z kaydırması ve üst yüzeyden yükseklik girilir. Açık kontrol düğmesi iki gerçek kutu ağının ortak eksen sınırlarını ölçer; yatay örtüşme, dikey fark ve dört yandaki taşma ayrı gösterilir. Değişen giriş eski sonucu kaldırır. Türkçe önizleme ve ES-059 sentetik yerleşim senaryoları otomatik doğrulanır; gerçek Windows etkileşimi, yük, denge ve üretim doğrulanmadı. İnceleme taslağın ölçülerini ve mevcut dosya çıktısını değiştirmez.

### İncelenen kaide ve kutu için yerel GLB

Yerleşim kontrolünden sonra ayrı dosyada iki temsili ağ indirilebilir. Girişler değişirse önce yeniden incelemek gerekir; eski sonuç asenkron indirme başlatamaz. Tek kutu projesi, kalibrasyon ve kaynak dosya değişmez. ES-060 gerçek GLB’yi açıp metrik dönüşümleri ve boşluğu doğruladı; Windows indirimi ve fiziksel uygunluk doğrulanmadı.

### Kaide yerleşiminde geri alma ve yineleme

Yalnız geçerli ve açıkça incelenen yerleşimler, aynı temsili kutu için bellekte en fazla 12 adım geri alınabilir. İncelenmemiş form değişiklikleri sonuç ve dışa aktarmayı kapatır; son incelenen ölçüler geri çağrılabilir. Yeni inceleme ileri adımları geçersiz kılar. Panel kapanınca veya kaynak kutu değişince geçmiş temizlenir. ES-061 gerçek ağ sınırlarını tekrar ölçer; fiziksel doğruluk ve canlı Windows bekliyor.

### İncelenen kaide yerleşimini yerel dosyadan sürdürme

Yalnız geçerli ve incelenmiş aktif yerleşim en fazla 1 KiB sürümlü JSON olarak dışa aktarılır. Aynı kutu boyutlarında yerel dosya seçilir; ölçü ve üstten görünüm uygulanmadan önce incelemeye açılır. Açık uygulama düğmesi mevcut yerleşimin oturum geçmişini sıfırlar; diğer kutu ölçüsü, bilinmeyen sürüm ve geçersiz yerleşim reddedilir. Dosya resim, fiziksel kalibrasyon, geçmiş veya yol içermez. ES-062 gerçek `File` verisinin yeniden kurulan iki ağda 2,25 mm örnek boşluğu koruduğunu doğrular. Windows dosya seçici/indirme ve fiziksel doğruluk ayrıca doğrulanmadı.

### Ayrı parçalardan temsili masa rafı

Görüntü çalışma alanında tabla genişliği, derinlik, raf altı yüksekliği, parça kalınlığı ve simetrik destek payı değiştirilebilir. Geçerli ölçüler açıkça incelenince üç parça ön görünüşte, iç açıklık ve dış ölçü ayrı görünür. İncelenmemiş ölçüler önceki sonucu gizler; kullanıcı geçerli ölçüleri inceleyebilir veya değişiklikleri bırakıp incelediği modele dönebilir. Yalnız incelenen model indirilebilir. ES-063 gerçek GLB tekrar açılırken adları, metre dönüşümünü ve değişen açıklığı doğrular. Windows indirmesi, yük taşıma, gerçek malzeme ve üretim doğrulanmadı.

### İki temsili montajın ayrılan alana göre kontrolü

İncelenen raf ve kutu-kaide aynı gerçek ağ sınırı karşılaştırmasını kullanır. Girilen X/Y/Z alanı, mevcut konumdaki bütün ağlarla eksen eksen kıyaslanır; gereken boyut ve kalan ya da eksik pay ayrı gösterilir. Taslak düzenlendiğinde önceki sonuç taşınmaz. Kaynak/geometri değişmez; döndürme, yerleştirme yolu, taşıma ve gerçek fiziksel uygunluk değerlendirilmez. ES-064 gerçek dönüşümlü ağları sınar; canlı Windows ayrıca doğrulanır.

### İncelenen raf düzenlemelerini geri alma ve yineleme

Beş ölçü birlikte ve geçerli olduklarında tek bir oturum adımı olarak kaydedilir. En çok 12 adım geri alınır; değişmeyen veya geçersiz bir giriş geçmişi bozmaz. Geri alma veya yineleme gerçek ön görünüş, alan karşılaştırması ve GLB için aynı incelenen ölçüleri kullanır. Panel kapatılınca oturum geçmişi silinir ve örnek ölçüler geri gelir. ES-065 iki gerçek GLB'yi yeniden açıp ölçer; Windows düğme/indirme davranışı ve fiziksel üretim doğrulanmadı.

### Temsili raf ölçüsü için Türkçe yazılı ve incelenen ses metniyle komut

Görüntü paneline yazılan veya ses incelemesinde açıkça seçilen tek raf komutu aynı ölçü doğrulamasına gider. Örnek: “Rafın derinliğini iki yüz elli milimetre yap.” Beş ölçü, sayıyla veya desteklenen tam sayı sözcükleriyle düzenlenebilir. Önizleme formu ve geçmişi değiştirmez; yalnız “Ölçüyü uygula” incelenen geometrinin yeni revizyonunu kaydeder. Eski önizleme yeni revizyona uygulanmaz. Yalnız temsili raf içindir; görev göndermez, mikrofon açmaz ve ses metnini kalıcı olarak saklamaz. ES-066 otomatik, gerçek Windows panel etkileşimi ve canlı mikrofon sırası bekliyor.

**Temsili raf proje dosyası:** Sadece son incelenen beş ölçü, sürümlü 1 KiB sınırındaki yerel JSON kopyasına yazılır. Önizleme modeli değiştirmez. Açık uygulama oturumdaki geri alma geçmişini korur; geçmiş, ağ veya kişisel dosya bilgileri JSON’a yazılmaz. ES-067 gerçek dosya ve yeniden açılan GLB ile doğrulanır; Windows dosya seçici ve indirme bekliyor.

### Tek oyuncak kolunun yerel GLB kopyası

Aktif oyuncak robotta “Tek oyuncak kolunu dışa aktar” bölümünden açıkça sol veya sağ kol seçilir. Dosya yalnız o kolun geometrisini birleşik sahnenin ölçeği ve duruşuyla taşır; görünüş, sohbet ve diğer parçaları taşımaz. ES-068 gerçek GLB’yi yeniden açıp sınırları doğrular. Windows indirmesi ve fiziksel ölçek doğrulanmadı.

### Temsili oyuncak omuz hareketi

Açık oyuncak modelinde bir kolun geçerli mevcut duruşundan 0–60° aralığında farklı bir son açıya ve 1–5 saniyelik süreye kopya hareket klibi hazırlanır. Zaman çizgisi şematik açı gösterir; modeldeki çalışma revizyonu değişmez. İndirilen gerçek GLB yalnız bir omuzun dönme izini içerir. Otomatik sınama dosyayı bağımsız GLTFLoader ile tekrar açar ve yarı sürede seçilen omuzun açısı değişirken diğer omzun sabit kaldığını görür. Fizik, Windows indirmesi veya üretim doğrulanmadı.

### Yerel oyuncak hareketinde iki bağımsız omuz kanalı
- Tek klipte sol ve sağ omuz ayrı ayrı seçilebilir. Her seçilen kolun hedef açısı ve başlangıç beklemesi bağımsızdır. Ortak zaman çizgisi seçilen anda her iki açıyı şematik olarak gösterir. Hareket taslağı çalışma modelini değiştirmez. Yeniden açılan GLB'de iki gerçek dönüş kanalı, ikinci omuzun bekleme süresi ve iki bitiş açısı bağımsız olarak sınandı. Canlı Windows dosya indirmesi veya fiziksel hareket doğrulanmadı.
