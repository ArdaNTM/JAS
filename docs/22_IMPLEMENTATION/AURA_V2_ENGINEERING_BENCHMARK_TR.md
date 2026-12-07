# Engineering Studio kıyası, sürüm 1

73 sabit görev [katalogda](../../aura-ui/benchmarks/engineering-studio.v1.mjs) ES-001–ES-073 kimlikleriyle bulunur. Kimlikler korunur; amaç, girdi, beklenen kontrol, kanıt türü ve gerekli kayıt ayrı alanlardır. Sıradan model önizlemesini profesyonel CAD, fiziksel üretim, canlı ses veya ticari ürünle eşdeğerlik olarak kabul etmiyoruz.

```sh
cd aura-ui
node --disable-warning=ExperimentalWarning --experimental-strip-types benchmarks/run-engineering-studio.mjs
```

- **Otomatik:** Otuz bir sabit görev. Sentetik düzeltilmiş Türkçe metin el ile girilen 3B komutla aynı koda ulaşır. Lamba parçası/ölçüsü/geri alma, robot ölçeği, GLB yazıp yerel okuyucuda açma ve GLB içindeki grup adları, gerçek STL yeniden okuma ve izinli komutun sınırı ve seçili abajurun açık yüzey kontrolü ölçülür. Node ortamında GLB FileReader uyumluluk katmanı vardır; gerçek tarayıcı ve mikrofon çalıştırılmaz.
- **Üretim girişi:** Kullanıcı arayüzü veya henüz uygulanmamış gerçek iş akışı gerektirir. Her görevin adımı ve ayrı kanıtı listelenir. Destek eksikse sonuç «çalıştırılmadı» kalmalıdır.
- **Donanım:** Windows, gerçek mikrofon, kamera veya yerel GPU gerektiren işler. Kullanıcı donanımı veya izinleri program tarafından kullanılmaz.

Çıktı bir yürütmeden o yürütmeye ölçülen süreyi ve sabit otomatik görevlerin gerçek sonuçlarını verir. Süreler üretim performansı eşiği değildir. Eksik koşullar başarılı sayılmaz. CLI herhangi bir otomatik görev başarısız olursa sıfırdan farklı kod döndürür; diğer sonuçları da yazar. Dosyalar bellekte açılır; kişisel içerik, dış servis veya gerçek cihaz gerektirmez.

Gerçek karşılaştırma yapılmadı; rapor her zaman `comparedToAstra: false` üretir. Doğrudan karşılaştırma imkânı yoksa sonraki bir raporda yalnız kaynaklı tahmini fark verilebilir. GLB/STL model birimleri fiziksel ölçü veya baskı doğrulaması değildir.

ES-052 yerel oyuncak robot dosyasını, düzenleme geçmişini, uzuvların yüzey ağını ve yeniden okunan GLB içindeki iki kararlı kol kimliği/dönüşümünü tek akışta ölçer. Çıktıda yirmi iki başarılı otomatik kontrol ve çalıştırılmamış 43 görev ayrı kalır. Dosya seçici, indirme ve gerçek Windows tarayıcısı ayrıca doğrulanmalıdır.

ES-053 iki sınırlı maket bloğunun birleşik çerçevedeki kutularını 0,1 birim ayrık, bitişik ve 0,1 birim örtüşür durumda karşılaştırır (tolerans 0,001 model birimi). Bu, gerçek yüzey teması veya çarpışma deneyi değildir.

ES-054 sentetik karton kutunun üç ayrı piksel ölçeğini bilinen 20 mm çizgiyle dönüştürür; 80 × 50 × 30 mm yaklaşık kutu verir. Bilinçli olarak 10 mm çelişen genişlikte kutu üretilmez. Fotoğraf, perspektif düzeltme, kapalı yüzey tahmini veya fiziksel doğruluk testi değildir.

ES-055 yerel PNG bölge aracının kullandığı gerçek ölçüm yordamına sentetik boyut ve koordinatlar verir; geçerli 160 × 100 piksel bölge ve 40 piksel yatay referans örnek kutunun ölçülerini korur. Dışarı taşan bölge reddedilir. Bu kıyas PNG kod çözmeyi veya tarayıcı etkileşimini içermez.

ES-056 yönü belirsiz Türkçe oyuncak robot komutunun açı bilgisini aynı yerel revizyona bağlı tutar. Kullanıcı sağ kolu açıkça seçmeden iki kol da değişmez; seçim sonrası gerçek ağdaki sağ kol dönüşü okunur. Aynı eski seçimin yeni revizyona uygulanması reddedilir. Sentetik incelenmiş ses metniyle aynı ayrıştırma yolu test edilir; canlı mikrofon değildir.

ES-057 üç görünüşün ölçüm sonucunu 80 × 50 × 30 mm olarak korur. Bağımsız temsili kutu taslağı 90 × 50 × 30 mm olarak yazılır; yerel GLB okuyucusu 12 üçgeni ve metreye çevrilmiş üç ağ boyutunu yeniden ölçer. Bu bir dolu kutu temsili ve dosya denetimidir; gerçek nesnenin taraması, tarayıcı indirme veya üretim doğrulaması değildir.

ES-058 bağımsız, sürümlü bir JSON taslağını gerçek yerel File nesnesiyle yeniden açar. Yeniden düzenlenen ağın boyutları okunur; bilinmeyen sürüm reddedilir. 1.024 bayt sınırını aşan dosya okunmaz, kaynak ölçüleri ve PNG bu biçime girmez. Gerçek dosya seçici ve indirme Windows üzerinde ayrıca doğrulanacaktır.

ES-059 iki gerçek kutu ağının ortak eksen sınırlarından kaide yerleşimini inceler. Merkezde eş seviye; 15 mm sağa kaydırınca 5 mm taşma; +2 mm boşluk, -2 mm iç içe geçme ve yatay ayrılma beklenir. Bu analiz yük veya denge hesabı değildir.

ES-060 incelenen kaide ve kutuyu ayrı GLB olarak üretip gerçek yerel okuyucuda açar. Türkçe parça adları, metre cinsinden dönüşümler, 3 mm boşluk ve iki ağın 24 üçgeni doğrulanır. Tarayıcı indirme ve gerçek fiziksel uygunluk değildir.

ES-061 iki incelenen yerleşimi geri alıp yeniden uygular; gerçek ağların Y sınırlarından 0 ve 3 mm boşlukları yeniden ölçer. Önceki adımdan yeni inceleme açılırsa eski ileri adım kullanılamaz. Fiziksel montaj veya Windows sonucu değildir.

ES-062 mevcut iki parçalı yerleşimi ayrı bir JSON dosyasından açar ve yeniden kurulan ağlar arasında 2,25 mm boşluğu ölçer. Başka kutu ölçülerinde dosya reddedilir. Gerçek dosya seçici ve fiziksel model doğrulanmadı.

ES-063 temsili masa rafında kenardan destek payını değiştirir. Gerçek GLB dosyası üç adlandırılmış parçayı, 36 üçgeni, 400 mm tabla genişliğini, temas yüksekliğini ve 300 mm destek açıklığını korur. Aşırı pay reddedilir. Bu, fiziksel uyum veya dayanıklılık kanıtı değildir.

ES-064 aynı sınırlı ağ yordamında masa rafı ve kaide-kutu montajlarının gerçek dönüşümlü sınırlarını ölçer. Rafın derinliği için 5 mm eksik pay ve yana kaymış kutuyla birlikte 100 mm dış genişlik doğrulanır; geçersiz alan reddedilir. Fiziksel yerleşim kanıtı değildir.

ES-065 iki gerçek GLB dosyasını yeniden açar: geri alırken rafın derinliği 210 mm, destekler arası açıklık 330 mm; yinelemede 250 mm ve 300 mm ölçülür. Geçersiz bir düzenleme geçmişe alınmaz. Bu ölçüler yalnızca temsili modeldedir.

ES-066 sentetik olarak yanlış algılanan Türkçe ses metnini düzeltip sayıyla yazılan eşdeğer komutla aynı raf taslağına ulaştığını denetler. Önizleme geçmişi değiştirmez; onay sonrası yeniden açılan GLB 250 mm derinlik verir, eski önizleme güncel revizyona uygulanmaz. Mikrofon, Windows ve genel amaçlı 3B modelleme doğrulanmadı.

ES-067 incelenen raf ölçülerinin taşınabilir JSON dosyasından okunmasını, onaydan önce değişiklik yapılmamasını, oturumda geri alınmasını ve yeniden açılan GLB’de 440 × 120 × 253 mm ölçüyü doğrular. Sonuç 24/67 otomatik başarılı, 43 görev çalıştırılmadı. Fiziksel üretim, gerçek Windows dosya seçici ve indirme ayrıca doğrulanmalıdır.

ES-068 yalnız sağ oyuncak kolunu, %120 ölçek ve 30° omuz dönüşü sonrasında GLB olarak yeniden açar. Sağ kol kimliği ve iki ağ kalır; diğer parçalar yoktur. Birleşik sahnedeki iki uç gerçek ağdan karşılaştırılır. 25/68 görev otomatik doğrulandı; kalan 43 görev çalıştırılmadı. Fiziksel ölçek, üretim ve Windows indirmesi doğrulanmadı.

ES-069 üç parçalı masa rafı ve kutu-kaide maketinin altı dik açılı eksen dizilimini karşılaştırır. Verilen iki alana mevcut yönelimde sığmaz; her örnekte yalnız Z, Y, X dizilimi yeterlidir. Ayrı bir ağ kopyası Y ekseninde 90° çevrilip yeniden ölçülür. Kaynak yönelimi değişmez. Sonuç 26/69 otomatik başarılı, 43 görev çalıştırılmadı. Fiziksel yerleşim, çarpışma ve canlı Windows arayüzü doğrulanmadı.

ES-070 için 1024 bayta kadar yerel kutu-kaide JSON dosyası önce kaynak ölçüsü olmadan önizlenir, açık onaydan sonra iki parça düzenleyiciye alınır. Geçmiş taşınmaz; yeni Türkçe virgüllü ölçü düzenlemesi geri alınabilir. Yapılan değişiklik ve geri alma ayrı gerçek GLB’lerde 4,75 ve 2,5 mm açıklık olarak yeniden ölçülür. Toplam 27/70 otomatik başarılı, 43 görev çalıştırılmadı. Canlı Windows ve fiziksel yerleşim doğrulanmadı.

ES-071 açık kutu ve kaidede tam Türkçe kenar payı komutunu önizler; açık onaydan sonra kutuyu ortalar ve kaideyi yeniden boyutlandırır, dikey açıklığı korur. Yeniden açılan GLB’lerde dört kenarın 5,25 mm olduğu ve geri almanın özgün dört payı geri getirdiği ölçülür. Toplam 28/71 otomatik başarılı, 43 görev çalıştırılmadı. Akustik dikte, canlı Windows ve fiziksel uyum bu sınamada yer almaz.

ES-024 artık daire ve içe çentikli yaprağın ağ kapaklarını ölçer; bağımsız kontur alanı hesabı ve yeniden açılan iki GLB’nin gerçek üçgen alanlarıyla karşılaştırır. 29/71 görev otomatik geçti, 42 görev çalıştırılmadı. Katman ölçüleri model birimi cinsindendir; kapalı katı veya fiziksel üretim doğrulaması değildir.

ES-072, Türkçe 2,5 model birimi genişlik komutunu önizler, ayrı onayla rölyefin bütün katmanlarını aynı oranda yeniden boyutlandırır ve geri alır. Bağımsız yeniden açılan iki GLB’de X genişliği ve sabit .14/.085/.12 model birimi katman kalınlıkları ölçüldü. 30/72 otomatik geçti, 42 çalıştırılmadı. Akustik dikte, canlı Windows ve fiziksel ölçek denenmedi.

ES-073 incelenen sentetik Türkçe ses metninde yanlış birimi düzeltir. Önizleme kişisel bir taslağa yazmaz; kullanıcı uyguladıktan sonra dışa aktarılan GLB 40 mm genişlik gösterir, geri alma 50 mm’yi geri getirir ve silindir merkezinin X değeri −5 mm olarak korunur. İki GLB bağımsız yerel okuyucuda yeniden ölçülür. Toplam 31/73 otomatik başarılı, 42 çalıştırılmadı. Akustik dikte, canlı Windows arayüzü, fiziksel üretim ve tarayıcı indirme doğrulanmadı.

ES-074, 302 baytlık gerçek JSON proje dosyasını açar. Kullanıcı önizlemede mevcut 60 mm modeli değiştirmeden üç parçayı görüp metin taslağına alabilir. Silindir X konumu −7,25 mm olarak düzenlendiğinde ayrı onayla 48 mm genişliğinde üç parçalı GLB oluşur. Geri alma, ikinci GLB’de 60 mm genişliği ve X −5 mm konumunu geri getirir. İki GLB bağımsız yerel okuyucuda yeniden ölçülür. Toplam 32/74 otomatik başarılı, 42 çalıştırılmadı. Akustik dikte, Windows dosya seçici ve indirme, fiziksel üretim ve gerçek GPU kabulü doğrulanmadı.

ES-075, aynı renkli iki kutuyu sıra numarasıyla ayırt eder. “Genişlik 38,5 mm” yalnız ikinci parçayı etkiler; komut önce önizlenir ve çakışma oluşturacak konum değişiklikleri reddedilir. Düzenlenebilir yerel proje yeniden açıldıktan sonra tanımlanan sıra korunur. İki gerçek GLB yeniden okunarak parça genişlikleri [40, 38,5, 20] mm ve geri alma sonrasında [40, 30, 20] mm ölçülür. Toplam 33/75 otomatik başarılı, 42 çalıştırılmadı. Fiziksel uyum veya gerçek Windows/GPU kabulü gösterilmez.

ES-076 sentetik ve düzeltilmiş Türkçe ses metniyle aynı renkli kutulardan açıkça ikinci parçayı seçer. Eski revizyon ve yanlış birim reddedilir; ayrı uygulama ve geri alma sonrası yeniden okunan GLB genişlikleri [40, 34,5, 20] / [40, 30, 20] mm. 35/77 otomatik başarılı, 42 çalıştırılmadı. Fiziksel mikrofon, üretim ve gerçek Windows/GPU kabulü gösterilmez.
ES-077, uygulanan üç parçalı temsili kompozisyondan iki parçayı ayrı seçip gerçek ağlardan çıkarılan sınır kutularını karşılaştırır. Yeniden açılan GLB’nin bağımsız üçgen koordinatları X için 7 mm açıklık, Y için tolerans içinde bitişiklik ve Z için 10 mm örtüşme verir. Kutular arasındaki 7 mm mesafe fiziksel yüzey açıklığı değildir. Toplam 34/76 otomatik başarılı, 42 çalıştırılmadı; canlı Windows ve fiziksel uyum doğrulanmadı.

ES-078, uygulanan kutu ve silindirin 12 + 128 üçgenini dosya dışa aktarmadan gerçek yerel ağdan alır. Ortak SVG izdüşümünde 180° bakış değişikliği ekrandaki sırayı tersine çevirirken parça kimlikleri ve X merkezleri −22 / 22 mm olarak kalır. Toplam 36/78 otomatik başarılı, 42 çalıştırılmadı. 3B tel kafes gözden geçirme aracıdır; fiziksel kabul, canlı Windows ve GPU performansı gösterilmez.

ES-079, aynı ölçüde iki ayrı kutunun gerçek izdüşüm çizgilerini ekran dönüşümüyle sınar. Ayrık bakışta ilk kutu seçilir; iki çizgi örtüşürse seçim yapılmaz. Bakış değişmeden önceki basış geçersizdir ve iki parça merkezi −22 / 22 mm olarak kalır. Toplam 37/79 başarılı, 42 çalıştırılmadı. Yerel canlı Windows fare/dokunmatik kabulü ve fiziksel uyum bu sonuçla gösterilmez.

ES-080 aynı renkli iki kutunun ikincisini gerçek izdüşüm çizgisinden seçip düzenleme için ayrı hedefe alır. Türkçe genişlik komutunun önizlemesi modeli değiştirmez. Onaydan önce, onay sonrası ve geri alma sonrası üç ayrı GLB yeniden açılır; genişlikler sırasıyla [20, 20], [20, 26] ve [20, 20] mm. Önceki seçim aynı ağ geri gelse bile yeni revizyona uygulanmaz. 38/80 otomatik başarılı, 42 çalıştırılmadı. Yerel canlı Windows fare/dokunmatik ve klavye odağı ile fiziksel uyum bu sonuçla gösterilmez.

ES-081 seçili temsili silindiri açıkça verilen X/Y/Z merkezine ayrı bir kopya olarak ekler. Çakışan dış sınırlar reddedilir; kaynak iki parça ve kimlikleri değişmez. Düzenlenebilir yerel proje yeniden açıldı. Bağımsız GLB okuyucusu kopyanın merkezini [−7,25; 32; 18,5] mm, boyutlarını [10; 12; 10] mm ölçtü. Geri alma sonrası ayrı GLB yalnız ilk iki kimliği içerir. Toplam 39/81 otomatik başarılı, 42 çalıştırılmadı. Fiziksel çarpışma, üretim ve canlı Windows arayüzü doğrulanmadı.

ES-082 temsili üç kutuda ayrı X veya Y değişikliğini çakışma nedeniyle reddeder. Bir bütün olarak geçerli X/Y/Z yerleşimi yazılı Türkçe ve düzeltilmiş ses metniyle aynı önizlemeyi üretir. Ayrı onaydan sonra yerel proje yeniden açılır; bağımsız GLB okuyucusu ilk kutunun merkezini [30,25; 30; −0,5] mm, geri alma sonrası [−30; −30; 0] mm ölçer. Diğer kutuların kimliği ve konumu değişmez. Toplam 40/82 otomatik başarılı, 42 çalıştırılmadı. Yalnız son konumun dış sınırları incelenir; hareket yolu, fiziksel uyum ve canlı ses/Windows doğrulanmaz.

ES-025 Görüntü stüdyosunda elle girilen yerel konturu sınar. Çapraz kenarlı girdi reddedilir ve ağ oluşturulmaz. Düzeltilen içe çentikli beş köşe 4 mm kalınlıklı bir GLB verir; bağımsız GLTFLoader ile açılan kopyada 16 üçgen, sıfır açık kenar, 40 × 30 × 4 mm sınır ve 840 mm² üst kapak alanı bulunur. Bu dalda 41/82 otomatik geçti, 41 çalıştırılmadı. Fiziksel baskı, malzeme dayanımı ve canlı Windows dosya indirmesi doğrulanmadı.

ES-083 incelenen dekoratif konturu sürümlü yerel JSON kopyasına kaydeder. Koordinatlar ve kalınlık milimetrenin yüzde biri olarak tutulur; yalnız doğrulanmış köşe sırası ve kalınlık saklanır. Dosya mevcut taslağı ancak ayrı onayla değiştirir. Yeniden açılan taslak düzenlenebilir; bağımsız GLB okuyucusu eski 4,5 mm ve yeni 7,25 mm kalınlığı, sabit 40,25 × 30 mm alan sınırını doğrular. Kaynak baytları değişmez. Toplam 42/83 otomatik başarılı, 41 çalıştırılmadı. Fiziksel baskı ve canlı Windows dosya seçici doğrulanmadı.
ES-021 daha önce çalıştırılmamış kapalı altıgen rölyef sınamasını tamamlar. “Sarı altıgenden dekoratif rozet oluştur” komutu geometrik altıgeni seçer. Üretim ağı ile GLTFLoader’ın yeniden açtığı GLB’de ana plakanın kapağı altı benzersiz köşe içerir; 20 üçgen ve hatasız kenar komşuluğu bulundu. Dünya sınırları 2,4 × 2,078461 × 0,14 model birimidir. Fiziksel baskı, diğer katmanlarla katı birleşim veya Windows arayüzü doğrulanmadı.

Bu ortak adayda metinle altıgen rölyef, elle çizilen kontur plakası ve düzenlenebilir kontur dosyası ayrı giriş yollarıdır. Tek ölçüm çalıştırmasında ES-021, ES-025 ve ES-083 dahil 43/83 otomatik başarılı; 40 çalıştırılmadı. Sonuçlar fiziksel baskı, canlı ses veya Windows donanım kabulü yerine geçmez.

ES-084 yalnız seçili köşeyi, incelenen revizyona bağlı iki eksenli bir değişiklikle düzenler. Sınır dışı koordinat ve önceki revizyona ait önizleme reddedilir. Ayrı onaydan sonra yeniden açılan yerel JSON’da üçüncü köşe (50,25; 34,75) mm, diğer dört köşe ve kalınlık değişmeden kalır. Bağımsız GLTFLoader üç kopyada sırasıyla 40,25 × 30 × 4,5; 50,25 × 34,75 × 4,5 ve geri alma sonrası 40,25 × 30 × 4,5 mm ölçer. Kaynak JSON değişmez; dosya biçimi önceki sürümle aynıdır. Toplam 44/84 otomatik başarılı, 40 çalıştırılmadı. Canlı Windows ve fiziksel üretim doğrulanmadı.

ES-085 aynı seçili köşeye Türkçe sayı sözcükleriyle veya rakamla tek X/Y değişikliği önizler. Seçili olmayan veya eski revizyona bağlı hedef işlenmez. Ayrı uygulama sonrası JSON yeniden açılır; bağımsız GLTFLoader 54,25 × 36,75 × 4,5 mm ölçer. Kaynak ve diğer köşeler korunur. Uygulama yalnızca yerel düzenleyiciden ve açık onayla yapılabilir. Doğrudan mikrofon veya tanıma kalitesi sınanmadı. Toplam 45/85 otomatik başarılı, 40 çalıştırılmadı.

ES-086 bekleyen ses metninde yanlış birimi (“santimetre”) seçili üçüncü köşenin yerel inceleme kopyasında “milimetre” olarak düzeltir. Görüntü stüdyosunda kullanıcı önce köşeyi seçer, bekleyen metnin kopyasını açıkça açar, sonra önizler ve ayrı uygulama düğmesine basar. Uygulama yalnız aynı kaynak metin, köşe ve revizyon için geçerlidir; sekme gizlenince yerel inceleme kapanır. Ana ses metni ve sohbet/görev taslakları değişmez. Düzenlenebilir JSON yeniden açıldı ve bağımsız GLTFLoader 54 × 36 × 4,5 mm ölçtü; başka köşe ve özgün dosya değişmedi. Bu dalda 46/86 otomatik başarılı, 40 çalıştırılmadı. Enjekte edilen metin mikrofon, Türkçe ses tanıma veya canlı Windows kabulü değildir.

ES-034 hazır GLB’nin yalnız görüntülenen sahneye ait olduğunu sınar. Dekoratif altıgen rölyefin ilk GLB kopyası yerel tel kafeste önizlenir; sahne genişliği değiştiğinde eski indirme hakkı ve geç gelen hazırlık sonucu geçersizdir. Açıkça yeniden hazırlanan kopya ayrı düğmeyle indirilir. Bağımsız GLTFLoader ilk ve yeni ağın genişliğini 2 ve 3 model birimi olarak ölçer. Önceden diske indirilen bir dosya silinmez. Toplam 47/86 otomatik başarılı, 39 çalıştırılmadı. Canlı Windows dosya indirme ve fiziksel üretim doğrulanmadı.

ES-020 kutulu kitap rafı örneğinde orta rafı önizleme ve açık onayla çıkarır. Ayrı ayrı üretilip bağımsız GLTFLoader ile açılan üç GLB, ilk/çıkarılmış/geri alınmış montajlarda 6/5/6 ayrı parça, her değişmeyen parçanın aynı kimliği, konumu ve boyutları ile geri gelen `orta-raf` kimliğini doğrular. Bu, belirli montaj örneğinin yerel düzenleme yoludur; genel montaj üretimi, yük hesabı ve canlı Windows tarayıcı indirmesi doğrulanmadı. Toplam 48/86 otomatik başarılı, 38 çalıştırılmadı.

ES-022 kapalı, ayrık iki deliği olan temsili dekoratif plakayı sınar. Gerçek GLB bağımsız GLTFLoader ile açıldı: 60 üçgen, sıfır açık/aşırı paylaşılan/aynı yönlü çift kenar; üst ve alt kapak 3.650 mm² ve zıt doğru yönde. Aynı doğru üzerindeki kapak köşeleri, duvarla ortak kenar verecek biçimde ayrıldı. Bağımsız ışınlar dış plağa çarptı, her iki deliğin ortasından geçti. Ayrı sentetik arızalı ağda bir hatalı normal ve bir sıfır alanlı üçgen ayrı gösterildi. 47/86 otomatik geçti, 39 çalıştırılmadı. Fiziksel baskı, üretim ve canlı Windows doğrulanmadı.

ES-087 iki delikli dış biçimi ve delik çevrimlerini yalnızca 0,01 mm tamsayı koordinatları içeren yerel JSON olarak kaydeder. Yeniden açılan dosyanın dış sınırı, iki deliği ve yüzeyi yeniden denetlenir. Dosya önizlemesi mevcut taslağı değiştirmez; açık uygulamadan sonra ilk deliğin sol kenarı 10 → 11,25 mm ve kalınlık 4,5 → 7,25 mm olarak düzenlendi. İki bağımsız GLTFLoader açılışı 80 × 50 mm dış ölçüyü, iki deliğin açık kaldığını ve eski deliğin kenarındaki örnek noktanın yeni kopyada katı olduğunu doğruladı. İkinci delik ve kaynak dosyanın baytları korundu. 48/87 otomatik başarılı, 39 çalıştırılmadı. Fiziksel baskı, malzeme ve canlı Windows dosya işlemleri doğrulanmadı.

Birleşik adayda yukarıdaki ayrı dal toplamları toplanmaz: tek katalog ve tek ölçüm çalıştırmasında ES-020, ES-022, ES-034 ve ES-087 birlikte başarılı; 50/87 otomatik başarılı, 37 çalıştırılmadı. Açılışta stüdyo hâlâ ayrı bir yükleme parçası; bu derleme kanıtı gerçek GPU hızı veya Windows donanım kabulü değildir.

ES-040 standart üç görünüş ölçülerinden önce aynı görünüşteki iki ayrı referans çizgisinin mm/piksel oranını karşılaştırır. Ön ve yan görüntünün birbirinden farklı piksel ölçekleri olabilir. Kullanıcı bu denetimi görünüş bazında seçer; eksik veya %2’den fazla farklı ikinci referansla model üretilmez. Yan referans düzeltildiğinde ilk ölçekler korunur ve örnek 80 × 50 × 30 mm kalır. İkinci çizgi görselden otomatik çıkarılmaz; sonuç perspektif veya ölçüm doğruluğu garantisi değildir. Tek katalogda 51/87 otomatik başarılı, 36 çalıştırılmadı.

ES-042 yerel dekoratif tablanın ve iki farklı işaretinin ortak dikey eksen etrafındaki gerçek üçgen koordinatlarını sabit bakışta çizer. Açık oynatma ile 250 ms’de 45° görülür; duraklatmadan sonra geciken kare bunu değiştiremez. Çizelgede 500 ms’ye gitmek 90°’yi ve aynı SVG yollarını verir. Oynatma 1 saniyede durur; gizlenen, kapanan veya kilitli arayüz hareketi sürdürmez. Otomatik katalog 52/87 başarılı, 35 çalıştırılmadı. Fizik, gerçek ekran gecikmesi veya Windows GPU performansı doğrulanmadı.

ES-016 mevcut dört parçalı kompozisyonda seçilen kutuyu sabit tutar. Diğer üç parçayı sıra, X boşluğu ve Z orta çizgisini koruyarak üst yüzeye hizalar; yerleşim açık uygulama gerektirir, eski revizyon yeniden uygulanamaz. Bir bağımsız GLTFLoader açılışı dört kararlı kimlik, 3/3 mm ara boşluk, 14/14 mm dış pay ve üç sıfır dikey boşluk ölçtü. Bu, taşınabilir kalıcı montaj bağı veya yapısal dayanıklılık hesabı değildir. Otomatik katalog 53/87 başarılı, 34 çalıştırılmadı.

ES-019 oyuncak robot gövdesinde iki ayrı omuz bağlantısını ve her bağlantının kendi kolunu taşıdığı gerçek sahne ağacını doğrular. Türkçe önizleme 0,90–1,50 model biriminde omuz uzaklığı gösterir; uygulama iki kolu simetrik taşırken mevcut kol açılarını değiştirmez. Dört bağımsız GLTFLoader açılışında gövde/bağlantı/kol kimlikleri korundu; X konumları ±0,45 → ±0,62 → ±0,45 → ±0,62, gövde genişliği 0,73 → 1,07 → 0,73 → 1,07 model birimi olarak ölçüldü. Otomatik katalog 54/87 başarılı, 33 çalıştırılmadı. Bu yerel, önceden tanımlı oyuncak geometrisidir; genel montaj çözümü, yapı hesabı veya gerçek donanım doğrulaması değildir.

ES-017 Görüntü stüdyosunda iki ayrı katı kürsü maketinin X yüzeyleri arasındaki işaretli uzaklığı gösterir. Üç ayrı GLB bağımsız olarak yeniden açılır; 0, +0,1 ve −0,1 model birimi temas, boşluk ve çakışma olarak ayrılır. Türkçe önizleme ±0,001 model birimi temas toleransını belirtir. Yalnız bu eksenlere paralel temsili çift ölçülür; genel çarpışma, hareket, dayanım veya donanım testi değildir. Katalog 55/87 otomatik başarılı, 32 çalıştırılmadı.

ES-018 yerel masa lambasının üç parçası için oturum içi düzenleme geçmişine bağlı ayırma ve yeniden birleştirme sağlar. Başlangıç, ayrılmış ve yeniden birleştirilmiş GLB kopyaları ayrı ayrı açılır; üç parça kimliği ve parça başına iki ağ bileşeni korunurken başlangıç ile son dönüşüm matrisleri ve sınırlar bire bir aynı kalır. Ayrılmış örnekte dış sınırlar kesişmez. Bu, geçici sahne animasyonu, fiziksel montaj veya üretim doğrulaması değildir. Katalog 56/87 otomatik başarılı, 31 çalıştırılmadı.

**ES-023:** Birleşik masa lambasının taban, gövde ve abajur düzlemlerinde gerçek üçgen ağından üç ayrı yatay dış çizgi ölçülür. GLTFLoader ile yeniden açılan GLB'nin genişlik, derinlik ve alanları bağımsız 24 kenarlı çokgen hesabıyla karşılaştırıldı. Çizgiler ortak ölçekte; değerler fiziksel birim veya baskı doğrulaması değildir. Ayrı yerleşim, tepeye denk gelen düzlem, açık veya çoklu dış çizgiler bu kontrolde desteklenmez.

**ES-015:** Temsili kitap ayracının ilk sürümü A korunur. Türkçe önizleme ve ayrı onayla yalnız B'nin dört köşe kenarına eşit pah verilir. Üç ayrı GLB yeniden açılır; A'nın konum dizisi ve yüzeyi aynı, iki sürümün dış sınırı 30 × 130 × 2 mm. B'nin 2,5 mm pahı kapak alanını 3900 mm²'den 3887,5 mm²'ye indirir. Tasarım karşılaştırma oturumu yereldir; üretim veya baskı doğrulaması değildir.

ES-005 açılmış yerel oyuncak robotta gerçek Görev gönderim yordamını "Onu uzat" ve düzeltilmiş sentetik ses metniyle çalıştırır. Kullanıcıdan kol ve miktarı sorar; bu taslağın kol uzunluğunu henüz düzenleyemediğini belirtir. İki omuzun 20°/0° durumu ve revizyon geçmişi korunur; eski açı seçimi geçersizleşir ve komut Core'a gitmez. Başka modelin komutu veya Sohbet akışı bu kuralla yakalanmaz. Bu dalda 80/92 otomatik sonuç ve 12 çalıştırılmamış görev ayrı tutulur. Gerçek Windows ve mikrofon ayrıca doğrulanmalıdır.
