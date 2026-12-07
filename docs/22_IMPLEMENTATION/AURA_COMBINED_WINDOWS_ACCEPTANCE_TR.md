# AURA birleşik Windows kabul kontrolü

Bu belge kurulum izni veya canlı test sonucu değildir. Öncelik, aday sürümü çalışan kuruluma dokunmadan D: üzerindeki ayrı ve yazılabilir bir klasörde doğrulamaktır.

1. **Aday sürüm:** GitHub’daki doğrulama adayının tam commit’ini ve sürüm kilidini kontrol et. Gerekli dosyaları yalnızca D: üzerindeki ayrı kopyaya al. Mevcut AURA kurulumu, yerel ayarlar, model dosyaları ve Docker/PostgreSQL/MinIO verileri yerlerinde kalır.
2. **Otomatik ön kontrol:** Aday kopyadaki tek tık doğrulayıcıyı çalıştır. Sürüm bütünlüğü ve arayüz testi geçmeli. Bu ön kontrol kamera ve mikrofonu açmaz; başarılı olması canlı donanım testinin yerine geçmez.
3. **Arayüz ve sahne:** 3B sahneyi aç, dar ve geniş pencerede kontrolleri dene. Parçaları ayır ve birleştir. Kamera kapalıyken sahne kontrolleri çalışmalı; durum okunur ve kamera işlemleri ayrı görünmeli.
4. **El takibi:** Yalnızca test sırasında kamerayı aç. El kontrolünü ayrı başlat. Önce “el algılandı”, sonra tutuş durumu görünmeli. Başparmak ve işaret parmağını birleştirip yana hareket ettir; model dönmeli. El kaybolduğunda hareket durmalı. İki elle yakınlaştırmayı ayrı dene. Kontrolü kapattıktan sonra gecikmiş kare modeli oynatmamalı.
5. **Konuşma, görev ve uyandırma:** [Ses kabul listesi](AURA_VOICE_WINDOWS_ACCEPTANCE_TR.md). Soğuk ve sıcak ölçümü ayır, yanıtı kesmeyi ve hoparlör yankısını dene. Sohbette bir görev cümlesi kendiliğinden görev oluşturmaz. “Hey AURA”yı ayrı, izinli oturumda dene. İşin sonunda mikrofon ve kamerayı kapat.
6. **Çevrimdışı ışık:** Kişisel olmayan bir örnek görsel seç. Bölgesel ışığı ayarla, önce/sonra görünümünü ve sıfırlamayı dene. Orijinal dosya değişmemeli. PNG yalnızca indirme düğmesine basıldığında oluşmalı.
7. **Evrim:** Araştırma ve hareket azaltma denemelerinin testte geçmesi, canlı otomatik evrim demek değildir. Mevcut uzak depolamayı veya izin kurallarını değiştirme; izinsiz zamanlayıcı, ağ erişimi veya arka plan kurulumunu açma.

Kabulden sonra yalnızca doğrulanmış aday aktarılır. Her başarısız kontrolde hangi adımın durduğu ve önceki kurulumun değişip değişmediği yazılır.

## Ayrı ölçüm turları: mavi ev ve Türkçe konuşma

Bu izole aday yerel el kesintisi ve yanıt sürelerini aynı sürümde gösterir. Aşağıdaki turları ayrı yap; ikinci tur için kamera gerekmez. Hiçbir ölçüm tek başına gecikmenin nedenini kanıtlamaz.

1. **Mavi ev:** Aynı görüntü alanında fareyle döndürmeyi, sonra el kontrolünü ayrıca açıp on saniye tutarak döndürmeyi karşılaştır. Normal bırakma, elin kadrajdan çıkması ve yeniden tutmayı ayrı dene. Kaynak örneği aralığı, algılayıcının işlediği kareler ve aktif tutuşu sıfırlayan olaylar ayrı değerlerdir. Normal bırakma bir kesinti olarak sayılmamalı; uygun el bulunmayan işlenmiş kareyi zaman aşımıyla karıştırma. El kontrolü kapanınca tanıyı, kamera kapanınca görüntüyü görmemelisin.
2. **Tek seferlik ses:** İzin verip ses ölçümünü aç. Aynı Türkçe cümleyi önce soğuk, sonra en az üç sıcak denemede kullan. “Durdur”dan yazının gelmesine kadar geçen süreyi ayrı yaz. İptal edilen denemeyi toplama katma.
3. **İki yönlü sohbet:** Ayrı sohbet oturumunda kabul edilen metinden ilk yanıta, ilk yanıttan metin akışının tamamlanmasına ve seslendirme isteğinden yerel sunucu yanıtına kadar olan değerleri not al. Bir yanıtta tamamlanmadan susturmayı dene; metin devam etmeli, susturulan eski ses kendiliğinden başlamamalı. Sunucu yanıtı veya tarayıcı ses zamanlaması hoparlörde duyulan an değildir. Canlı duyulan tepkiyi ayrı kaydet.
4. **Sonuç:** Yalnız aday commit’ini, başarılı/başarısız adımı, sayısal süre veya sayaç özetini ve gözlenen davranışı paylaş. Görüntü, ses ya da konuşma metni gerekmez. Bir test başarısız olursa çalışan AURA kurulumu olduğu gibi kalır.

Birleşik otomatik sınama sentetik cihaz olaylarında iki akışın sayaçlarını ve temizleme sınırlarını kontrol eder. Gerçek kamera, mikrofon, hoparlör, GPU, Windows ve daha akıcı el kontrolü henüz doğrulanmadı.

## Ayrı klavye ve Türkçe gezinme turu

Bu geliştirme adayı gerçek Windows kabulü yerine geçmez. Sensörleri açmadan mavi evde Tab ile 3B görünüme ulaş; yön tuşu, artı/eksi ve Home’u dene. Bir sonraki Tab sahneyi terk etmeli; Görev / 3B alanına dönünce aynı tuşlar metin düzenlemeyi veya sayfa gezinmesini engellememeli. Çok satırlı taslağı gönderme: önce paragrafların görünmesini kontrol et. Ardından ayrı bir boş taslakta “Ajandamı göster” komutunu gönder. Yalnız açık yerel ajanda paneli görünmeli; hiçbir takvim dosyası seçilmemeli veya görev oluşturulmamalı. Sesle aynı kısayolu daha sonra, yalnız açık bir mikrofon oturumunda, ses incelemesindeki ayrı düğmeyle dene.

İsteğe bağlı 3B çizim ölçümü çalıştırılırsa önce boşta, sonra odaklı tuşlarla hareket ederken ayrı on saniyelik deneme yap. Ölçümde ana iş parçacığı süresini kamera FPS’i, GPU veya algılama gecikmesi diye yorumlama. Ana uygulama ve birleştirilmiş bileşenler gerçek Vite sunucu görünümünde cihaz isteği olmadan doğrulandı; gerçek odak geçişi ve Windows ayrıca bekliyor.

## Ayrı Türkçe raf düzenleme turu

1. Kamera ve mikrofon kapalıyken Görüntü stüdyosundaki temsili rafı aç. “Rafın derinliğini 250 mm yap” komutunu yaz. Önizlemede 210 → 250 mm görünmeli; vazgeçince değişiklik uygulanmamalı. Yeniden önizleyip “Ölçüyü uygula” de. Geri alma 210 mm’ye dönmeli.
2. Daha sonra izinli bir mikrofon oturumunda “Rafın derinliğini iki yüz elli milimetre yap” de. Ses metnini kontrol edip gerekirse düzelt; “Düzeltme yerine git” yalnızca seçimi değiştirmeli. “Raf ölçüsü önizlemesini aç” görevi göndermez ve ölçüyü değiştirmez. “Ölçüyü uygula” ayrı kalmalı.
3. Mikrofonu kapat. Yanlış birim ve birden fazla talebi bir arada dene: geçerli raf önizlemesi oluşmamalı. Ayrı “Ajandamı göster” kısayolu raf yerine ajandayı açmalı. Sonuçta yalnız gözlenen davranış, aday sürümü ve gerekiyorsa sayısal ölçüyü kaydet.

Otomatik sınamada sentetik metin, düzeltmeye gitme, yanlış birim reddi, taslak sınırı, onay, geri alma ve farklı Türkçe yolların sunucu tarafı görünümü kullanıldı. Gerçek tarayıcı odağı, mikrofon ve Windows fiziksel testleri açık.

## Ayrı masaüstü katmanı ekran turu

İzinli Windows test kopyasında iki ekran aynı anda bağlıyken masaüstü katmanında yerel bir mavi ev paneli aç. Ctrl + Alt + H ile etkileşimi açıp paneli ikinci ekranın kenarına taşı. İkinci ekran çıkarılırsa sürükleme sona ermeli; aynı panel ana ekranda erişilebilir kalmalı. Kalan ekranın çözünürlüğünü veya konumunu değiştirince panel kenar dışına kaçmamalı; uzun içerik panel içinde kayabilmeli. Etkileşim kapatılınca tıklamalar masaüstüne geçmeli. Kamera, mikrofon, hesap veya yeni uygulama izni gerekmez. Otomatik test Electron ekran olaylarını taklit eder; gerçek Windows ve karma ölçekli iki ekran sonucu bekliyor.

## El döndürmesinde tek çizim kuyruğu

Canlı el dönüşü kabul edilmiş model sonucunu artık ayrı bir kamera animasyon karesinden geçirmez. Döndürme adımı doğrudan sahnenin çizim karesinde, görüntü çizilmeden önce uygulanır. Bırakma, kayıp, gizleme, görünümü sıfırlama ve fare ile tutma bekleyen adımları temizler. Bu düzenleme kameradan yeni kare istemez ve takip hızını artırmaz. Ayrı adayda aynı mavi ev ve aynı pencere boyutunda fare ile dönmeyi ve el tutuşunu karşılaştır; parmaklar ayrıldıktan veya el kadrajdan çıktıktan sonra sahneye eski hareket eklenmemeli. Kare kuyruğu otomatik olarak sınandı; iyileşmenin derecesi canlı Windows kamerasında henüz ölçülmedi.

## El dönüşü: kabulden ilk çizim çağrısına

Aynı mavi ev ve aynı çözünürlükte 3B çizim ölçümünü ayrı turlarda kullan. Fare dışındaki hareketi kapatıp fareyle çevir: el dönüşü satırı boş olmalı. Açık izinle kamerayı ve el kontrolünü ayrı başlat, bir sonraki 10 saniyede tek elle tut ve yana kaydır. “El dönüşü kabulünden ilk çizim çağrısına” değeri yalnız gerçekten yerel dönüş uygulanan grupları sayar; aynı kareden önce kabul edilen örneklerden ilkini esas alır. Seçim, bırakılan veya iptal edilen hareket olayları dahil değildir. Çizim çağrısının dönmesi GPU'nun bitirdiğini veya kullanıcının dönen modeli gördüğünü göstermez. Az sayıda örnekle sonuca varma; takılmanın gözlendiği anı ve mevcut kamera örnek aralığını ayrı değerlendir.

## Birleşik aday: el döndürme ve karşılıklı konuşmada eski sesin ayrılması

Adayın arayüzü ile AURA Çekirdeği aynı commit’ten olmalı. Çalışan sürümü değiştirme. Ön kontrol hiçbir cihazı açmamalı; bir cihazı kullanmak için yalnız ilgili test turunda ayrı izin ver.

1. **Cihazlar kapalı:** Mavi evi fareyle döndür ve 3B çizim ölçümünü başlat. On saniye sonunda kare sayısı çıkabilir ama el ölçümü “Geçerli el çizimi yok” demeli. Kamera ile mikrofon ayrı kapalı kalmalı.
2. **Yalnız kamera:** “Yerel kamerayı aç”, sonra “El kontrolünü başlat”. Aynı pencere ve modelde on saniye örnek al, tek elle tutup döndür, bırak ve yeniden tut. Model bırakınca durmalı. El dönüşünün çizim çağrısına ulaşma ölçümünü kamera örnek aralığından ayrı değerlendir. İşin sonunda önce el kontrolünü, sonra kamerayı kapat.
3. **Yalnız mikrofon:** Karşılıklı sohbeti açık izinle başlat. İlk yanıt okunurken “Yanıtı sustur” ve metnin devam ettiğini gözle. Ardından yeni bir Türkçe cümle söyle. Yeni yanıtın sesi başlayabilir; önceki okuma geri gelmemeli. Aynı sürümde olmayan Çekirdekte kimliği doğrulanamayan ses çalınmamalı, yanıt metni kullanılabilir kalmalı. Kimlik bir izin veya kullanıcı doğrulaması değildir. Oturumu kapatınca mikrofon bırakılmalı.
4. **Rapor:** Tam commit, tur, beklenen/görülen davranış ve varsa sayısal süre yeterli. Ses kaydı, kamera görüntüsü veya konuşma metni paylaşma. Otomatik sınama sentetik hareket ve ses olayıyla çalışır; gerçek Windows akıcılığı, GPU ve hoparlörde ilk duyulma bu sınamayla kanıtlanmaz.

### Seyrek çizimden sonra el dönüşü

Yeni bir kamera karesi istemeden, gecikmiş bir çizimde tek elle döndürmenin birikmiş kısmı ilk kareye yığılmaz. Görünür adım sınırlandırılır; yalnız taze kalan hareket sonraki çizimlere ayrılır. Bırakma, kayıp veya süresi dolan sonuç kalan hareketi durdurur. Ayrı, izinli kamera turunda aynı mavi ev ve pencere boyutunda bunu önceki adayla karşılaştır. Otomatik sınama sentetik çizim aralığı kullanır; gerçek Windows kamerasında akıcılık ve FPS henüz ölçülmedi.

### Aynı adayda el dönüşü ve yerel ses

Bu birleşik aday el dönüşü sınırını, daha yeni yerel yanıt seslendirmesini ve eski bildirimin çalmasını engelleyen düzeltmeyi içerir. Arayüz ve Çekirdek aynı aday commit'inden olmalı. Çalışan AURA sürümüne dokunmadan, yalnız ayrıca izin verilen ayrı D: kopyasında şu sırayla dene:

| Tur | Yalnız açık olan | Beklenen |
| --- | --- | --- |
| 1 | Cihaz yok, mavi ev ve fare | Fare doğal dönmeli; el ölçümü olmamalı. |
| 2 | Kamera ve ayrı el kontrolü | Tek elle tutup yavaşça çevir. Tutmayı bırakınca, el kadrajdan çıkınca veya görünüm kapanınca eski hareket geri gelmemeli. Aynı pencere ve modelde önceki adayla karşılaştır. |
| 3 | Cihaz yok, yazılı sohbet ve yerel ses çıkışı | Çok bölümlü bir Türkçe yanıtı yeniden seslendir. Sıra korunmalı. Durdurup farklı bir bölümü seçtiğinde eski bölüm geri gelmemeli. |
| 4 | Yalnız açık izinle mikrofon | Ayrı soğuk/sıcak konuşma turunda önceki sesi sustur; yeni ses/metin ayrı kalmalı. |

Her tur sonunda onu kapat. Doğal bir olay bildiriminin süresi beklerken biterse başlamaması beklenir; gerçek görev ya da gereksiz bir onay isteği sırf bunu tetiklemek için oluşturulmaz. Bu durum otomatik sınamada sentetik ses zamanlayıcısıyla üretildi. Beklenen ile gözleneni, tam aday commit'ini ve isteğe bağlı sayısal süreyi yaz; kamera görüntüsünü, sesi veya metni paylaşmak gerekmez. Çizim çağrısı GPU süresini ya da gözle algılanan akıcılığı ölçmez; tarayıcı ses zamanlaması da hoparlörde ilk duyulma anını göstermez.

## Ayrı Türkçe 3B düzenleme ve el kontrolü turu

Bu iki kaynak dalın birleştirilmiş arayüzü otomatik olarak sınandı; canlı Windows sonucu değildir. Yetki verildiğinde D: üzerindeki ayrı aday kopyasında aşağıdaki turları yap. Çalışan AURA’ya ve mevcut verilere dokunma.

1. Kamera ve mikrofon kapalıyken kutu ve silindirli örneği uygula. İkinci parçayı yerel tel kafesten seçip düzenleyiciye al. Kopyanın X/Y/Z merkezini ayrı gir. Önizleme modeli değiştirmemeli; açık uygulamadan sonra üçüncü parça görünmeli. GLB’yi yeniden aç ve geri almadan sonra ilk iki parçanın değişmediğini doğrula.
2. Ayrı ve izinli bir mikrofon oturumunda “İkinci parçanın çapını on dört virgül beş milimetre yap” de. Metni gözden geçir, sonra parça değişikliğini önizle ve ayrıca uygula. Metin incelemeye geldikten sonra kompozisyon revizyonu değişirse eski komut uygulanmamalı. Mikrofonu kapat.
3. Ayrı kamera oturumunda mavi evde fare ve el dönüşlerini karşılaştır. Eli kadrajdan çekince kalan hareket uygulanmamalı. Bu tur 3B kompozisyonu veya ses yetkisini değiştirmemeli. El kontrolünü ve kamerayı kapat.

Otomatik kanıt: gerçek Türkçe bileşenler, revizyona bağlı inceleme, yerel kopya ve geri alma, sentetik el hareketi kaybı ve susturma sayacı; ayrıca ES-081 bağımsız GLB ölçüleri. Canlı kamera/mikrofon, duyulan ses, GPU ve fiziksel uyum bekliyor.

## 6 Aralık: yerel 3B ve ses incelemesi ortak adayı

Adayın iki girdisi #516 (Türkçe yerel kontur düzenleyicisi) ve #517 (seçili ses metni ve bölüm oynatma), ortak tabanı #479’dur. İki girdide de ve #496’da Core ağacı aynıdır: `569bfb9249d6526593646e66fcfe86f58abc716d`. Birleşim Core, izin veya yerel sağlayıcı ayarlarını değiştirmez. Bu aday, kurulumu ya da ana dal değişikliğini yetkilendirmez.

- **Ayrı iş akışları:** Düzeltilen konuşma metninden seçili bölüm, açık eylemle sohbet veya görev taslağına eklenir; inceleme açık kalır ve hiçbir şey gönderilmez. Konuşma metnindeki mevcut 3B parça önizlemesi ancak aynı revizyon açıkken sunulur. Ayrı kontur düzenleyicisindeki Türkçe komut (yazılı veya elle yapıştırılan metin), seçili köşeyi önizler; ayrı onay gerekir. Konuşmadan kontura otomatik aktarım yoktur.
- **Otomatik kanıt:** Aynı üretim bileşenlerinde her yolun ayrı Türkçe kontrolü ve yanlış revizyonun reddi; önceki bölüm oynatma ve bekleme sınırları; ES-085 dahil 45/85 modelleme görevi çalıştı ve geçti, 40’ı çalıştırılmadı.
- **Canlı kabul bekliyor:** Windows’ta yalnız açık onayla ayrı D: kopyasında önceki el/kamera karşılaştırmasını, Türkçe mikrofon ve hoparlörü, metin seçimini ve yerel dosya seçici/indirme işlemlerini ayrı ayrı gözle. Gerçek el takibi, mikrofon, hoparlör, Passkey ve GPU performansı otomatik kanıttan çıkarılamaz.

## 6 Aralık: fare ile el kontrolünün aynı sürümde kabulü

Önceki ortak #520 ile fare/el sahipliği #519 aynı adayda değerlendirilir. Core, yerel izinler, kamera açma koşulu ve çalışan kurulum değişmez. Gerçek test için ayrıca izin verilmedikçe Windows’a kurulmaz.

1. Aynı “Mavi ev” modelinde önce kamera kapalı, sonra el kontrolü ayrı başlatılmışken **fareyle** döndür; aynı pencere boyutu ve çizim ayarını kullan. Ardından yalnız **el hareketiyle** döndür. Her birini ayrı kaydet.
2. El kontrolü açıkken fareyi basılı tutup el hareketiyle dönüş ve iki elle yakınlaştırmayı ayrı dene. Fare sürüklemesi sürerken bu sinyaller dönüş/yakınlaştırma üretmemeli. Fareyi bırak, sonra yeni bir el hareketi yap; önceki hareket sıçramamalı ve yeni hareket alınmalı. Odak kaybını/bırakmayı ayrı tekrarla.
3. Sonra kamerayı kapat. Düzeltilen Türkçe metnin iki farklı bölümünü sohbet ve görev taslaklarına ayrı ekle, gönderme. Kontur komutunu ayrı yerel panelde önizle; önceki koordinatların açık uygulamaya kadar korunduğunu doğrula. Ses ve kamera performans sonuçlarını karıştırma.

Otomatik birleşik senaryo, eski el hareketinin bastırıldığını ve yeni hareket için tek ölçüm oluştuğunu doğrular. Bu, fiziksel el takibi, akıcılık, kamera izni, ses tanıma veya donanım gecikmesi ölçümü değildir.

### Fareden el kontrolüne geçiş

1. Açık 3B sahnede tek elle tutma ile modeli çevir. Tutmayı sürdürürken sahneyi fareyle sürükle; el imleci gizlenmeli ve model yalnızca fareyi izlemeli.
2. Fareyi bıraktıktan sonra hareketin eski konumdan sıçramadığını gözle. El tekrar yeterli sayıda yeni karede tutma algıladığında dönüş devam etmeli. İki elle yakınlaştırmada da başlangıç aralığı yeni karelerle ölçülmeli. Kamera ayrı bir eylem olmadan kapanıp açılmamalı.
3. Oturum tanılamasında aktif el kontrolünü kesen fareye geçişler ayrı sayılır. Bu sayı süre ya da akıcılık ölçümü değildir. Yerel otomasyon geciken sonucu ve yeniden tutmayı sınar; canlı Windows kamerası ve fiziksel akıcılık ayrıca bekliyor.

## 6 Aralık: fare sonrası el kontrolü ve tek seferlik yerel kayıt

#535 ve #538’in ortak test adayıdır. İki girdi ve birleşimde Core ağacı aynıdır: `569bfb9249d6526593646e66fcfe86f58abc716d`. Ayrı ve ayrıca izin verilen D: test kopyasında, aynı aday commit’iyle aşağıdaki turları yap. Bu aday kurulum izni vermez.

1. Mikrofon kapalı kalsın. Mavi evde fareyi El Kontrolü açıkken sürükle ve bırak. Eski çıkarım sonradan ulaşırsa model sıçramamalı; yeni tek el tutuşu ve iki el yakınlaştırması önce yeniden ölçülmeli. El kontrolünü ve kamerayı kapat.
2. Ayrı izinle tek seferlik mikrofonu dene. Ortam AURA Core ile uyumlu kayıt biçimi sunmazsa AURA mikrofon izni istememeli, anlaşılır Türkçe bilgi ile yazılı giriş açık kalmalı. Normal ortamda yalnız kendi oturumunda açık Durdur sonrasında yeni ses metni incelemeye gelmeli; kaydı kendiliğinden kapatma veya geçersiz kapsayıcı metin oluşturmamalı.
3. Sonuçta görüntü, ses veya konuşma metni paylaşmak gerekmez. El akıcılığı, cihaz izinleri, gerçek ses kapsayıcı/kod çözücü, tanıma kalitesi, GPU, hoparlör ve donanım süreleri canlı Windows’ta ayrı ölçülür; otomatik sonuç donanım kabulü değildir.

## 6 Aralık: yerel kayıt ve düzenlenebilir 3B araçlar birlikte

Bu aday #539 ve #544'ü aynı Core ağacıyla bir araya getirir. Önceki fare/el ve tek seferlik yerel kayıt turlarını ayrı tut. Bunları bitirip cihazları kapattıktan sonra Görüntü stüdyosunda dört parçalı yerel örneği yazılı olarak aç. Taban kutusunu seç, 3 mm boşlukla hizalamayı önce önizle, sonra ayrı düğmeyle uygula. Geri alma eski konumları geri getirmeli. Bir konturda mevcut ses taslağını kullanırsan önce metni düzelt ve yalnız seçili köşeyi önizle; farklı kontura geçince eski öneri uygulanmamalı. Yerel kayıt biçimi desteklenmezse aynı geometri düzenlemesi yazılı yolla yapılabilmeli.

Temsili bir 3B nesnede önce GLB kopyasını önizle. Sahneyi kapatır veya nesneyi değiştirirsen önceki kopyanın indirme düğmesi kalmamalı. Yeni kopya için yeniden önizleme ve ayrı indirme gerekir. Bunlar otomatik yerel testlerde sınandı; canlı Windows, gerçek kamera/mikrofon, yerel dosya kaydı, GPU ve fiziksel model doğrulaması ayrı kabul adımlarıdır.

### Sürekli dinleme kesintisinden sonra yerel kontur

Ayrı ve izinli D: testinde diğer ses oturumlarını kapat. Sürekli dinlemeyi açıkça başlat ve yerel tanıma sürerken mikrofon bağlantısı kesilirse dinleme kapanmalı; Türkçe durum görünmeli. O anki eski metin sohbete, göreve veya kontura düşmemeli. Mikrofon geri geldikten sonra dinlemeyi açıkça başlat ve yeni bir kontur komutu ver. Önce hangi metnin geldiğini, ardından yalnız seçili köşenin önizlemesini kontrol et. Ayrı “uygula” eylemine kadar geometri değişmemeli. Farklı köşe seçilirse önceki öneri geçersiz olmalı. Çalışan AURA kurulumunu veya izinleri değiştirme.

Otomatik birleşik sınama, kullanıcı cihazına erişmeden üretim dinleme kancasına taklit cihaz ve yerel tanıma sonuçları verir. Canlı Windows ve fiziksel mikrofon kabulü değildir.

### Sürekli dinlemede ayrı çözümlenebilir ses bölümleri

Yerel HTTP(S) adresinde uyumlu AudioWorklet bulunan tarayıcıda açık başlatma sonrası yalnız yerel Core'a, algılanan konuşma için tek kanallı, kendi başlığı olan WAV bölümü iletilir. Yerel çalışma modülü yüklenmeden mikrofon izni istenmez. Mikrofon sesi hoparlörde çalınmaz. Önbellek bellekte yaklaşık 10 saniye ile sınırlıdır. Konuşma başlangıcı kayıpsa bölüm iletilmez; yalnız ses öncesi isteğe bağlı bölüm ve sondaki en çok bir 100 ms'lik blok eksik olabilir. Donanım/işlem kopuşunda bekleyen sonuç iptal edilir. Dosyadan açılan paketli Electron ve AudioWorklet sunmayan ortamda önceki yerel WebM/Ogg yolu korunur; eski yolun geç parçaları tek başına çözülemeyebilir. Yazılı giriş ve mevcut tek seferlik kayıt yolu değişmez.

Üretim yakalama kancası ve worklet sentetik örneklerle sınanır; bu, Windows mikrofonu, tarayıcı uyumluluğu veya konuşma tanıma kalitesi kanıtı değildir. Yerel denemede kullanılan sentetik 480 Hz Opus tonunun tam WebM ve Ogg kopyaları FFmpeg ile açıldı, başlıksız sonraki WebM kümesi ile Ogg sayfaları açılamadı. Sabitlenmiş PyAV sürümüyle üretim Core kod çözücüsünün ayrı denemesi de tam kapsayıcıları açtı, geç parçaları reddetti ve kullanıcı arayüzünün oluşturduğu test WAV bölümünü doğru örnek sayısıyla çözdü. Bu kod çözme denemesi yerel modeli çalıştırmadı; canlı kabul ayrıca gerekir.

## Ekran düzeni değişince eski işaretleri kaldırma

İzinli ekran incelemesindeki bölge işaretleri yalnız inceleme başlatıldığında görülen ana ekran düzenine aittir. Ana ekran, çözünürlük, konum, ölçek veya yön değişirse eski işaretler kaldırılır; geç gelen bir sonuç onları geri getirmez. İnceleme metni yine bir önceki görüntüyü açıklayan tahmin olarak kalabilir. Yeni işaretler için yeni bir incelemeyi ayrıca onayla. Otomatik yeniden okuma yoktur. Bu davranış taklit Electron ekran olaylarıyla sınandı; canlı Windows ve karma ekran ölçeği doğrulaması bekliyor.

## Açık son panele klavyeyle gitme

Ana ekran katmanını etkileşimli açıp denetimlerde “En son panele git” düğmesine Tab ile ilerle ve Enter’a bas. Bu ekrandaki son açık panelin adı odaklanmalı ve ekran okuyucu başlığı okuyabilmeli. Başlıktayken Esc ile denetimdeki düğmeye dön; Tab ve Shift + Tab olağan işlevlerini korumalı. Açık panel yoksa veya etkileşim kapalıysa düğme bulunmamalı. Dar pencerede denetimler kendi içinde kayar. Bu işlem ekran okumaz ve izin istemez. Olaylar taklit odak hedefleriyle sınandı; canlı Windows odağı ve ekran okuyucu doğrulaması bekliyor.

Bir panelin “Kapat” düğmesini klavye veya ekran okuyucuyla etkinleştirince ana ekranda odak denetimlere dönmeli ve panelin kapandığı duyurulmalı. Fareyle kapatma odağı zorla değiştirmemeli. Yanıt beklerken başka bir denetime veya pencereye geçersen odak geri çekilmemeli. Etkileşim kapalıyken, yanlış ekran penceresinden veya artık görünmeyen eski panel için kapatma isteği kabul edilmez. Taklit odak ve Electron ekran olayları sınandı; canlı Windows ve ekran okuyucu doğrulaması bekliyor.

## Görev çubuğu çevresinde panel yerleşimi

Windows görev çubuğu ekranın altında veya kenarındaysa Astral panelleri taşınırken çalışma alanı içinde durmalı. Görev çubuğunun yeri veya çalışma alanı değiştiğinde kapatma düğmesi ve panel başlığı erişilebilir kalmalı; kısa paneller ve ana denetimler kendi içinde kayabilmeli. Ekran incelemesindeki bölge işaretleri tüm ekran koordinatlarını kullandığından, yalnız çalışma alanının değişmesi işaretleri kaydırmaz veya yeniden ekran okumaz. Negatif koordinatlı taklit ekranlar ve gerçek Electron konumlandırma işleyicileri sınandı; canlı Windows ve karma ekran ölçeği doğrulaması bekliyor.

## Bilgi panelini sürüklemeden başka ekrana taşıma

İki ekran bağlıyken etkileşimli Astral katmanında bir bilgi panelinin “Başka ekrana taşı” bölümünü aç ve görünen hedef ekranı seç. Ekran numaraları Astral’in soldan sağa, aynı yatay konumda yukarıdan aşağıya sıralamasıdır; ana ekran ayrıca belirtilir. Klavyeyle taşırken odak kaynak ekranda denetimlere veya katman başlığına döner; hedef pencere otomatik öne alınmaz. Aynı panel hedef ekranın çalışma alanına geçmeli, kopyalanmamalı ve kaynak ekrandan kalkmalı. Tek ekranda seçenek gösterilmez. Canlı oyun veya 3B hologramda yerel çalışma durumu ekranlar arası yeniden açılmasın diye bu seçenek sunulmaz. Ekran incelemesi işaretleri görüntünün ait olduğu ana ekranda kalır; izin veya ekran okuması başlatılmaz. Gerçek Windows çoklu ekran ve klavye odağı ayrı doğrulanır.

## Etkileşim kapandığında klavyeyi masaüstüne bırakma

Windows’ta bir metin düzenleyici açıkken Astral’i Ctrl + Alt + H ile etkileşimli aç. Katmanda gezin, sonra “Masaüstü denetimlerini kapat” düğmesine bas veya kısayolu yeniden kullan. Etkileşim kapanınca katman fare tıklamalarını ve klavye odağını tutmamalı. İki ekran varsa testi ikinci ekranın katmanı odaktayken tekrarla. Başlangıçta kapalı katman odak istememeli. Taklit Electron pencereleriyle odak kapatma sırası sınandı; canlı Windows ve hangi uygulamanın odak kazandığı işletim sistemi üzerinde ayrıca doğrulanır.

Birden çok panel açıksa ana ekran denetimlerindeki “Açık panel seç” listesinden istediğin paneli seçip “Seçilen panele git” düğmesine bas. Odaklanan panel üstte görünmeli; başlığında Esc ile denetimlere dönmeli. Seçilen panel kapanır veya bulunduğu ekrandan taşınırsa en son açık panel seçeneği kullanılmalı. Bu, yalnızca klavye odağını değiştirir; paneli veya ekran okuma iznini değiştirmez. Taklit odak olayları sınandı; canlı Windows ve ekran okuyucu doğrulaması bekliyor.

Katman yeni açılırken ekran düzeni veya etkileşim kipi değişirse güncel olay geç kalan açılış yanıtından önceliklidir. Klavye ve tıklama etkileşimi kapatıldıktan sonra eski yanıt denetimleri yeniden açmamalı; taşınmış panel önceki konumuna dönmemeli. Başlangıç isteği başarısız olursa katman güncel yerel olaylarla toparlanabilir. Bu yarış durumları taklit Electron olaylarıyla sınandı; canlı Windows davranışı ayrıca doğrulanır.
