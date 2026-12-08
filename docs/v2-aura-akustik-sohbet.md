# AURA: Hey AURA ile yerel Türkçe akustik sohbet adayı

Ayrı, açık onay verilen bir deney kipidir. Hazırlık kontrolünde tanıma ve ses bileşenleri doğrulanmışsa **Hey AURA ile Türkçe sohbet başlat** seçeneği görünür. Düğme yeni bir mikrofon onayı sorar. Bu kip eski **ses metnini inceleme** seçeneğinin yerine geçmez ve uygulama açılınca kendiliğinden başlamaz.

## Yalnız ayrı ve bağımsız incelemesi tamamlanmış ortam

Varsayılan kapalıdır. [Türkçe Nemotron tanıma adayı](v2-aura-nemotron-turkce-akis.md) için ayrı gizlilik/ağ ve lisans onayları, açıkça mevcut yerel Ollama ve doğrulanmış [Antalia kadın sesi](v2-aura-kulaklik-ve-antalia.md) gerekir. Yalnız bunlar değerlendirildikten sonra ilgili deployment bu deney kipini ayrıca seçebilir. Çalışma zamanı, ağırlık veya ses aygıtı bu kod tarafından kurulmaz; başka modele veya erkek sesine otomatik geçiş yoktur.

Yerel Core etkin akustik kipini doğrulamadan ve tarayıcı yankı engellemeyi açık bildirmeden akış başlamaz. Kulaklıkla kullanıma yönlendirilir. Kullanıcı mikrofonu kapatınca eski PCM yanıtı veya onay yeni bir konuşma turu açamaz. Yeni bir soru için **Hey AURA** gerekir. Yalnız tamamlanmış, çakışmayan yerel tanıma sonucu kısa canlı sohbet yoluna gider; taslak, plan, kamera, görev, bellek kaydı ve dış sağlayıcı açılmaz. Başlatmak için yanıt sesi ve yerel olay bağlantısı açık olmalıdır. Yanıt sesini kapatmak veya olay bağlantısının kopması bu akustik kipi ve bekleyen tanımayı durdurur. Bağlantının geri gelmesi ya da sesi tekrar açmak mikrofonu kendiliğinden açmaz. **Kes ve dinle** yalnız mevcut yanıtı keser, eski tanıma turunu temizler ve mikrofon açıkken yeni bir Hey AURA bekler.

AURA'nın yanıtı sırasında doğrulanan uyandırma o sesi kesebilir. O anda veya kısa yankı aralığında yakalanan komut atılır; tanıyıcının o tura ait bağlamı temizlenir. Bir an duraklayıp **Hey AURA** diye yeniden başlamak gerekir. Bu davranış kısa bir yeniden seslenme gerektirir, fakat yankının AURA'ya ait olduğu anlaşılmadan sohbeti başlatmasını önlemeyi hedefler. Gerçek yanlış algılama oranı veya yankı güvenilirliği ölçülmedi.

## Kanıt

- Üretim Core HTTP girişinde yetki, varsayılan kapalı kip, Antalia yokken reddetme, açık start onayı ve yalnız geçerli oturumun akustik bağlamını atma test edildi.
- Üretim tarayıcı oturumu kodu, yapay PCM ve yerel sağlayıcı örneği üzerinden tanınmamış/yarım/çakışmış metnin iletilmediğini, tamamlanan ve uyandırılmış turun yalnız yerel sohbete yönlendiğini doğruladı.
- Bu aday gerçek Nemotron, Antalia, Ollama modelleri, mikrofon veya hoparlörle koşulmadı; 12 GB sunucu, gerçek Türkçe tanıma/yankı ve bir saniyelik ilk duyulan yanıt doğrulanmadı. [Cihazsız akustik kabul](v2-aura-turkce-akustik-kabul.md) yalnız gerekli bağımsız incelemelerden sonra ayrı bir ölçümdür.

Canlı akustik sözler ve sesli yanıtlar sohbet paneli, altyazı ve yeniden seslendirme seçimine yazılmaz. Son turlar yalnız aynı geçerli akustik oturumun sınırlı bağlamında kalır; oturum kapanınca atılır ve yazılı sohbete veya göreve verilmez. Yazılı sohbet ve elle incelemeye alınan ses taslakları görünür kalır.
