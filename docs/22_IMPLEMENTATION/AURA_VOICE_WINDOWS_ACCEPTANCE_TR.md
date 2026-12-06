# AURA Windows sesli sohbet kabulü

Yalnız kullanıcının fiziksel Windows oturumunda, mikrofon için açık onayla
uygula. Otomatik testler gerçek ses veya gecikme ölçümü değildir. Branch/commit,
STT sağlayıcısı/modeli, CPU/GPU, yerel Ollama modeli, TTS sağlayıcısı, mikrofon
ve hoparlör/kulaklık kullanımını yaz. Başlamadan diğer ses oturumlarını kapat.

| Senaryo | Adım | Kabul ölçütü |
| --- | --- | --- |
| Soğuk ve sıcak ses | Core yeni açılmışken ve aynı oturumda ikinci kez “Bugün hava durumu nasıl?” de. | Konuşma bitişinden yazıya, ilk yanıta ve ilk duyar sese kadar üç ayrı süreyi yaz. Hava durumu iddiası değil, yerel akış ve gecikme ölçülür. |
| Duraksama | “Bana kısa bir fikir ver” cümlesinde doğal duraklama yap. | Yanıt erken bölünürse duraklamayı ve bölünme noktasını kaydet; kısmi/çift yanıt kabul edilmez. |
| İki tur | “Bir örnek şehir seç” de. Yanıttan sonra “Bir de o şehir için kısa bir gezi fikri ver” de. | İkinci yanıt ilk turdaki şehri kullanır; görev veya araç çalışmaz. |
| Yankı | Hoparlör açıkken AURA yanıt verirken sessiz kal. | Sistem kendi sesini yeni sohbet turu olarak eklemez. Sonra kulaklıkla karşılaştır. |
| Elle kes | Yanıt hazırlanırken veya ses duyulurken **Kes ve dinle**'ye bas; ardından ayrı cümle söyle. | Önceki konuşma kesilir, mikrofon açık kalır, yeni cümle tek bir sohbet turu olur. Eski ses geri gelmez. |
| Görev sınırı | Karşılıklı sohbet açıldıktan sonra “Kendini geliştir” de; ardından **Mikrofonu kapat**. | Sohbet yanıtı dışında işlem başlamaz ve mikrofon göstergesi kapanır. Normal ses inceleme modu, metni ancak kullanıcı eylemiyle iletir. |

Uyandırma ayrı bir oturum modudur. Yerel “Hey AURA” seçeneğini ayrıca dene:
tek başına söyle, göstergeyi bekle ve sonra komutu söyle. Komut kendiliğinden
gönderilmemeli. Karşılıklı sohbet denemesiyle sonuçları karıştırma.

### Tarayıcıda ses tamponu hazırlığı

İzinli ses oturumunda yanıt birden fazla ses parçası üretiyorsa, son kabul edilen parça için tarayıcı kuyruğunda bekleme, ses tamponunun hazırlanıp çözülmesi ve hazır tamponun Web Audio'ya verilmesi ayrı görünür. Ardışık parçalar önceki ses biterken bekleyebilir. Ses kesilince veya oturum bitince süreler temizlenir. Bu ölçüm hoparlör çıkışını, sunucudan gelen ilk sesi veya tüm yanıtı ölçmez. Tarayıcı zamanlaması ve kuyruk sahte donanımla sınandı; canlı Windows ve hoparlör doğrulaması bekliyor.

### Yanıt sesini susturma ve yeniden açma

İzinli açık bir karşılıklı sohbet oturumunda, AURA yanıt verirken üstteki **Yanıt sesi** düğmesini kapat. Çalan veya bekleyen tarayıcı sesi durmalı; metin tamamlanabilmeli ve açık mikrofon kapanmamalı. Yanıt sesini yeniden açınca yeni bir seslendirme isteği olmadan ses başlamamalı. Eski protokol ses paketlerini yalnız oturum kimliğiyle eşleştirdiği için, yeni bir seslendirme isteği başladıktan sonra eski ve yeni paketler bağımsız olarak ayırt edilemez. Gerçek Windows mikrofonu, hoparlörü ve bağlantı davranışı ayrıca doğrulanacak.

Ses isteği kimliği: İki yönlü sesin tarayıcıdan gönderilen her seslendirme isteği ayrı bir yerel kimlik taşır. Bir geçerli ses olayı bu kimliği bir kez kullanır. Susturma veya oturumu durdurma eski kimlikleri siler; yeni seslendirme başlasa bile önceki istekten gelen ses oynatılmamalı. Kimlik yetkilendirme işlevi görmez. Numara döndürmeyen eski çekirdekte yeni arayüz ses oynatmaz; eşleşen çekirdek sürümünü kullan. Önce güvenli model testi, gerçek hoparlör doğrulaması ayrı yapılır.

## Yerel Türkçe seste ölçüleri okuma

İzinli Türkçe Piper oturumunda metin yanıtına “Raf 250 mm, boşluk 12,05 cm” gibi bir örnek yazıp mevcut seslendirmeyi dene. Ekrandaki sayı ve birim kısaltmaları değişmez. Ses kopyası “iki yüz elli milimetre” ve “on iki virgül sıfır beş santimetre” olarak hazırlanır. Bu kural sınırlı birim listesi içindir; sürüm numaraları, bileşik birimler ve belirsiz ifadeler dönüştürülmez. Otomatik sınama yerel sağlayıcı sınırına aktarılan metni ve WAV paketini doğrular; gerçek hoparlörde telaffuz ayrıca sınanır.

## Yerel Türkçe seste tutarları okuma

Mevcut yerel Türkçe Piper ile “Toplam 1.250,05 TL; iade 2,50 EUR” yanıtını seslendir. Ses için “bin iki yüz elli Türk lirası beş kuruş” ve “iki avro elli sent” hazırlanır; ekrandaki metin değişmez. Yalnız açıkça belirtilen TL, TRY, EUR ve USD tutarlarında Türkçe sayı biçimi işlenir. Başka biçimlerde para birimi tahmini veya kur dönüşümü yapılmaz. Otomatik sınama yerel sağlayıcıya gönderilen metni doğrular; hoparlörde telaffuz ayrıca sınanır.

## Tek seferlik yerel kayıt desteği yoksa

Mikrofon düğmesi yalnız bu ortamın yerel kayıt arayüzü varsa kullanılabilir. Kayıt desteği yoksa yazılı giriş açık kalır ve AURA sesi tarayıcı tanıma hizmetine göndermez. Eski, yerel çalıştığı doğrulanmamış tarayıcı tanıma yedeği bu durumda engellenir; bu değişiklik tarayıcıda çalışan ayrı bir yerel model yüklemez. Gelecekte bir yedek ancak Türkçeyi mevcut çevrimdışı modelle ve işlem yerelliğini zorunlu kılarak çalıştırdığı doğrulanırsa değerlendirilebilir. Yerel kayıt destekleniyorsa izin ve Durdur sonrası mevcut AURA Core yolu değişmez. Canlı Windows ve cihaz kabulü ayrıca gerekir.
