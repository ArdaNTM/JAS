# AURA V2 başlangıç denetimi · 5 Aralık 2026

Bu kayıt seçilen dalların ve kaynakların 14:04 UTC denetimidir. Ana dal dışında hiçbir aday sürüm değildir. Canlı Windows veya donanım bu çalışmada sınanmadı.

## Depo ve kabul kanıtı

| Dal / aday | Doğrulanan durum |
|---|---|
| Ana dal `7cede3faff6f3950ae93efed70a1b391e2f8a148` | Başındaki değişiklik #286 birleştirmesi. Bu SHA için kontrol sorgusu çalışma kaydı döndürmedi; başka SHA'daki yeşil sonuç taşınmadı. |
| [#290](https://github.com/ArdaNTM/JAS/pull/290) `90c31d5` ve [#322](https://github.com/ArdaNTM/JAS/pull/322) `f0bfa5d` | Doğrulama geçmişi ve geri dönüş tabanı. #290'daki mavi evde fare çalıştı, el takibi takıldı. |
| [#343](https://github.com/ArdaNTM/JAS/pull/343) `d735e90`, [#364](https://github.com/ArdaNTM/JAS/pull/364) `f3e0833` | Her ikisi kesin uçta 12/12. Önce ayrı Windows el ve ses tabanı, sonra isteğe bağlı aynı sahne çizim yükü karşılaştırması. Kurulmadı. |
| [#376](https://github.com/ArdaNTM/JAS/pull/376) `28f55b0` | Kesin uç 13/13. Türkçe sohbet varsayılanı taslağı; önceki dört aday ve ana dal bu ucun üstsoyunda. Ana dala göre toplam fark 122 dosya. Tek satır değişiklik veya yerinde güncelleme gibi ele alınmamalı. |
| [#373](https://github.com/ArdaNTM/JAS/pull/373)–[#375](https://github.com/ArdaNTM/JAS/pull/375) | Bağımsız Türkçe hatırlatma, çalışma odası ve görüntü incelemesi taslakları. Her biri kesin uçta 12/12. #376 hepsini içeren toplam bir sürüm değildir. |

- Uzak başlık sorgusu 378 dal başlığı döndürdü. Açık PR sorgusu 100 kayıt ile sınırlıydı; bu sayı toplam açık PR sayısı değildir. İncelenen güncel taslaklar ile önceki çalışma dilimleri kapatılmadı veya birleştirilmedi.
- [V1 özellik kaydı](AURA_FEATURE_TRACKER.json) ve Core özellik listesi ana dal ile #376'da birebir aynı. Mevcut doğrulayıcı iki kesin SHA'da da 117 kaydı kabul etti. Tamamlanma denetimi 9 A + 20 B1 + 88 B2; 117 kapsamlı V1 kaydı raporladı. Bu sonuç yeni V2 yeteneği, canlı cihaz veya ürün sürümü kanıtı değildir.
- Ana dal HUD kilidinde Three.js 0.186.1, React 18.3.1, Vite 8.3.5 ve Electron 45.2.1 görülüyor. Bu denetimde bağımlılık taraması, lisans uyum kararı ve GPU ölçümü yapılmadı; işletim sistemi izinleri, ana dal ve üretim kurulumu değişmedi.

## Mevcut sistem ve sıradaki 3B kararlar

| Alan | Yeniden kullanılacak mevcut giriş | Henüz kanıtlanmayan |
|---|---|---|
| Sahne ve çizim | `DynamicHologram3D` ile Three.js, alternatif etkileşimli Canvas görünümü, `creativeScenes` ve odak/çizim seçenekleri. [Arayüz mimarisi](../14_FRONTEND/03_FRONTEND_STATE_MANAGEMENT_ARCHITECTURE.md) | Kalıcı ve genel tipli nesne grafiği, kararlı parça kimlikleri ve ayrı render motoru sınırı. |
| Düzenleme ve ses | `App` yerel Türkçe komutları, `VoiceTranscriptReview` açık onayı; lamba/oyuncak geçmişi `designRevision`. [Ses hattı](../09_VOICE/08_REAL_TIME_VOICE_STREAMING_AND_AUDIO_PIPELINE_ARCHITECTURE.md) | Aynı doğrulanmış işlemin rastgele destekli çok parçalı sahnede yazı ve mikrofon uçlarından kullanılması; belirsizlikte tek soru. |
| İçe/dışa aktarma | `creativeGlb` ve `creativeStl`; `localGlbPreview` seçili dosyayı sınırlı yeniden okur. Yerel aktarım taslağı #371 yalnız lambanın parametrelerini taşır. | Genel proje geçmişi, CAD katı model ve birim/tolerans standardı; STEP/3MF/USD çalışma hattı. |
| Görü ve kalibrasyon | İzinli pencere/PNG ve OCR ayrı; [görü mimarisi](../10_VISION/01_VISION_SYSTEM_ARCHITECTURE.md), yerel el takibi. | Kalibre çok açılı yeniden oluşturma, fotoğrafta görülmeyen geometri ve gerçek ölçü. |
| Evrim, yetki ve dayanıklılık | [Küresel mimari](../03_ARCHITECTURE/01_GLOBAL_ARCHITECTURE.md), var olan Gateway/Owner ve inceleme taslakları; yetkili kayıt tek kaynak. | Bir kamu kaynağından doğrulanmış, çalışan, izole geliştirme ve test kanıtına kadar uçtan uca Evolution çalışması. |

İlk üretim arayüzü kararı: Three.js önizleme olarak kalır. Çekirdeğin sınırlarını değiştirmeden, tipli sahne ve işlem katmanı; kimlik, geometri birimi, geçerli aralık, revizyon ve çıktı kanıtını ayrı tutmalı. Aynı işlemden görüntü ve dışa aktarma türetilir. İlk aday zararsız bir masa düzenleyicisi gibi basit fakat çok parçalı bir öğedir. Satış, üretim, fiziksel güvenlik veya başka bir sistemle eşdeğerlik sonucu çıkarılmaz. Bir sonraki ölçüm: eşdeğer Türkçe yazı/ses, kilitli parça ve belirsiz referansın reddi, geri al, GLB tekrar açılışı, ana ölçü ve parça sayısı.

### Araç elemesi: ilk tur

| Araç | Gerekçe ve sınır | Sonraki kabul |
|---|---|---|
| [Khronos glTF 2.0](https://registry.khronos.org/glTF/) | Var olan GLB hattının taşınabilir sahne biçimi. Düzenleme geçmişinin yerine geçmez. | İkinci okuyucuda düğüm, dönüşüm ve parça sayısı; dış kaynak açmadan. |
| [Blender](https://www.blender.org/about/license/) ve [betik güvenliği](https://docs.blender.org/manual/en/3.0/advanced/scripting/security.html) | Görsel üretim için aday, GPL dağıtım koşulları ayrı değerlendirilir. Kullanıcı yetkilendirmeden çalıştırılmaz; dış model veya betik otomatik çalışmaz. | Ancak izinli yalıtılmış bir adaptörün sabit girdileriyle geri dönüş, süre ve kaynak ölçümü. Bu çalışmada kurulmadı. |
| [CadQuery / OCCT](https://cadquery.readthedocs.io/en/latest/importexport.html) | STEP ve birim adaylığı; STEP tam parametre geçmişi değildir. Yerel bağımlılık, lisans ve Windows paket incelemesi henüz açık. | İşlevsiz örnekte katı model, ölçü, tolerans ve STEP turu. |
| [Manifold](https://github.com/elalish/manifold) ve [lisansı](https://github.com/elalish/manifold/blob/master/LICENSE) | Apache-2.0 örgü işlemleri için daha küçük bir aday. Garanti uygun girdiye bağlı; STL topoloji kanıtı değildir. | Geçerli/geçersiz ağ örneği, işçi bellek süresi ve dışa aktarıldıktan sonra doğrulama. |
| [OpenUSD](https://openusd.org/release/intro.html) | Katman ve sahne bileşimi için ileri aşama adayı; tek ilk iş akışına ek yük olarak alınmaz. | İkinci düzenleme katmanını veya varlık referanslarını gerçekten gerektiren kullanım çıktıktan sonra. |

Her çıktı [Türkçe ve donanım kabul koşullarına](AURA_V2_ACCEPTANCE_LEDGER_TR.md) tabidir. 50 vakanın hedefi kapsamı görmek içindir; yürütülmeyen test, performans veya kıyas sonucu olarak raporlanmaz.

### Evolution kaynak gözlem kaydı

Yerel Owner izniyle önceden onaylanmış servis bileşimine eklenen salt okunur inceleme, son en fazla 32 işi ve her işin doğrulanmış kaynak künyesini gösteren iç veri modelidir. Yeni, değişmemiş ve eski/çakışan gözlemler farklı durumlardır; eski sonuç güncel sürümü değiştirmez. İptal, süre aşımı, hata ve eski biçimde tamamlanmış işte kaynak kanıtı uydurulmaz. Künye, iş sonucu ve güncel kaynak aynı işlemde kaydedilir; iş geçmişinden silinen gözlem de silinir. Tam sürüm notu, kişisel veri, kurulum bağlantısı veya yetki kaydedilmez. Gerçek MCP Gateway ve SQLite, sabit HTTP test yanıtıyla çalıştırıldı. Standart başlangıçta servis kapalıdır; HUD, canlı internet, lisans inceleme, prototip çalıştırma veya otomatik uygulama/draft PR iddiası yoktur.

### Kaynaktan çalışan taslağa: yazı kontrastı

- Kaynak: W3C'nin [WCAG 2.2 kontrast tanımı](https://www.w3.org/TR/2023/REC-WCAG22-20231005/#dfn-contrast-ratio), [sRGB göreli parlaklık tanımı](https://www.w3.org/TR/2023/REC-WCAG22-20231005/#dfn-relative-luminance) ve [normal metin ölçütü](https://www.w3.org/TR/2023/REC-WCAG22-20231005/#contrast-minimum). Kaynak metni veya kodu kopyalanmadı; teknik yönteme dayanan özgün yerel uygulama, mevcut web bileşenleri dışında bağımlılık yüklemez. W3C'nin belge kullanım notları kendi kaynağında geçerlidir; uyumluluk veya sertifikasyon iddiası yoktur.
- Ölçülen boşluk: Yerel görüntü stüdyosundaki fotoğraf kontrastı kaydırıcısı iki tasarım renginin metin oranını ölçmüyordu. Sabit testte #777777 ile #ffffff yaklaşık 4,478:1, normal metin için 4,5:1 altında; aynı zeminle siyah 21:1. Örnek renkler AURA arayüzünün mevcut okuma performansını temsil etmez.
- İşleyen taslak: “Yazı ve zemin kontrastı” bölümünde renkleri seç, “Kontrastı ölç”e bas. Gerektiğinde siyah veya beyaz öneriyi ayrı örnekte gör; değişiklik uygulanmaz. Sıradan yazı ve iki opak renk için geçerlidir. Fotoğraf piksellerini okumaz, sayfaya genel erişilebilirlik sonucu vermez ve dosya, ağ, onay veya kurulum başlatmaz.
- Kanıt: gerçek görüntü stüdyosu ve sonuç bileşeni Vite sunucu tarafı görünüm testinden geçer; sayısal eşiğe yakın sabit örnekler, sorunlu veri ve iki Türkçe sonuç sınanır. Canlı Windows ve renk seçici etkileşimi bekliyor. Bu elle seçilmiş ve test edilmiş bir kaynak→özellik örneğidir, Evolution'un kapalı kaynak tarama/otomatik kurulum yolu açılmamıştır.

### Gelişim incelemesi: Türkçe ve tutarlı kanıt

Gelişim HUD'ı hedef ve karantina taslağı özetini birlikte doğrular. Kaynak yetki, test veya araç kaydı bildiren bir yanıt döndürürse ya da iki görünümden biri alınamazsa önceki doğrulanmış görünüm gösterilmez. Kapatılan incelemenin geç yanıtı yeni görünümü değiştiremez; statik paket sorgusundaki çelişki veya hata eski hazır paket listesini temizler. Sunucu durum kodları çevrilmeden iç protokolde kalır; ekranda doğal Türkçe durum ve hata metinleri, kaynak alıntıları ise ayrı etiketle görünür. HTTP yöntemi, izin ve Passkey denetimi değişmedi; HUD'a onay veya çalıştırma yetkisi verilmez. Otomatik doğrulama sabit test yanıtlarını ve HUD girişini kapsar; gerçek Windows sahip oturumu kullanılmadı.

### Yerel görev olayları

Sistem paneli artık yalnızca Core'un seçili görev için yayımladığı dört yürütme olayını Türkçe gösterir. Önceki araştırma/izin sayaçları bu akıştan hesaplanamazdı ve kaldırıldı. Eski görevden kalan veya başka görev kimliği taşıyan olaylar gösterilmez. Akışın gerçek veri alanına uyarlanan sesli bitiş bildirimi, yalnız önceden açıkça etkinleştirilmiş oturumlarda, taze ve eşleşen terminal olaylar için değerlendirilmeye devam eder. Görev sonucu, onay, ağ bağlantısı ve yetki kuralları değişmedi; pencereye yalnızca görev kimliği, olay, zaman ve varsa izinli durum taşınır. Otomatik testte Core biçiminde yerel test iletileri ve sistem paneli bileşeni kullanıldı; canlı WebSocket/Windows ve ses çıkışı doğrulanmadı.

### Salt okunur gelişim incelemesini yeniden deneme

Hedefler ve karantina taslakları birlikte yüklenir; bir yanıt veya JSON gövdesi 5 saniyede tamamlanmazsa iki okuma iptal edilir ve hiçbir kısmi kanıt gösterilmez. Yerel oturum yetkisi ve zaman aşımı farklı Türkçe durumlar üretir. Açık panelden kullanıcı yalnızca iki mevcut GET işlemini yeniden deneyebilir; kapanan panelin geç yanıtı işlenmez. Tekrarlanan kanıt kimlikleri veya tutarsız toplam doğrulanmış görünmez. Bu onay, imza, kaynak yürütme veya yetki değişikliği değildir. Gerçek yerel Windows oturumu ayrıca doğrulanacaktır.

### Sürekli gelişim durumunun bilinmediği anlar

Sürekli gelişim durumunda servis yanıtı veya zorunlu sahip/bağımsız doğrulama/Gateway bilgisi alınamazsa düğme “kapalı” yerine “durum doğrulanmadı” gösterir ve değişiklik yapmaz. Yalnız mevcut durum isteği veya kullanıcının açık düğme seçimi kullanılır. Eski durum cevabı yeni seçimi ezmez. Zamanında tamamlanmayan ayar isteği kendiliğinden tekrarlanmaz; sunucudaki sonuç okunana kadar doğrulanmış sayılmaz. Oturum kapanınca bekleyen tarayıcı isteği iptal edilir; daha önce sunucuya ulaşmış ayrı işlem için geri alma iddiası yoktur. Otomatik yarış/iptal testleri ve Türkçe Vite görünümü doğrulandı; gerçek yetkili Windows oturumu henüz denenmedi.

### Kaynaktan çalışan taslağa: iki zemine temas eden kenar işareti

- Kaynak: W3C'nin [WCAG 2.2, 1.4.11 metin dışı kontrast](https://www.w3.org/TR/2023/REC-WCAG22-20231005/#non-text-contrast) önerisi ve [komşu renkler açıklaması](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html#adjacent-colors). Teknik kural yeniden uygulandı; belge metni ya da harici kod kopyalanmadı, paket/kurulum yok.
- Açık, yerel araç: Kullanıcı tek opak kenar ve iki düz komşu renk seçip sonucu ister. İç ve dış oran ayrı ve eşik tam değerle değerlendirilir. Sabit #959595 kenar siyaha karşı 3:1 üstünde, beyaza karşı 2,99 civarında olduğu için geçmez; alternatif gri varsa gerçek iki oranıyla yalnız ikinci örnekte gösterilir. #555555 ve #aaaaaa için karşılayan tek gri bulunamaz. Genel erişilebilirlik veya bir tasarımın tüm odak durumlarına ilişkin sonuç verilmez.
- Gerçek stüdyo ve sonuç bileşeni Vite sunucu görünümü, sayısal sınır ve çözüm olmayan örnekle sınandı. Kaynak → küçük yerel özellik → test bu taslakla elde doğrulandı; Evolution kendiliğinden ağ taramadı, yükleme/onay yapmadı. Gerçek Windows renk seçimi bekliyor.

### Keşif kaydı ile statik paket kanıtını ayırma

Gelişim görünümü aynı önerinin hazır etiketiyle yetinmez: mevcut iki salt okunur yanıtın depo adı ve 64 basamaklı SHA-256 özeti birbiriyle eşleşirse eşleşen statik kaydı belirtir. Eksik/çelişkili kayıt, hazırlama reddi ve bekleyen öneri ayrı görünür. İstek başarısız olursa sıfır adet bulunduğu ima edilmez. Eşleşme iki yerel özetin tutarlılığıdır; arşiv bu görünümde yeniden okunmaz, yalıtılmış test veya PR kanıtı bulunmaz. Sahip onayı, kurulum, çalıştırma ve yeni veri erişimi yoktur. Gerçek Türkçe arayüz ve eşleşme/çelişki testleri doğrulandı; gerçek Windows ve yetkili kullanıcı oturumu bekliyor.
