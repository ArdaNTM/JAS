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

- Yerel belge kopyası: açılmış TXT/Markdown dosyasında bir satır farkı görüntülenebilir ve yalnız ayrı bir tıklamayla değişiklik yeni dosya olarak indirilebilir. Kaynak değişmez, UTF-8 BOM, özgün satır sonları ve önizleme sınırı dışındaki satırlar korunur; yükleme yok. Canlı Windows dosya indirme kabulü bekliyor.
- Yerel belge eşleşmelerinde kanıt kontrolü: tam ifade ve sıralı sonuçlar açıkça istendiğinde aynı seçili kaynaktan önceki/sonraki dizin girdisini, özgün satır/sayfa/hücre etiketiyle gösterir. Sonuç icat edilmez; alıntı dışa aktarımı ayrı kalır. Seçim, sınır ve kaynak ayrımı otomatik testli; Windows etkileşim kabulü bekliyor.
- Yerel karşılaştırmada tek seçili kaynak çıkarılırsa arama ve kaynak raporu durur. Kullanıcı yeni kapsam seçene kadar kalan belgeler kendiliğinden dahil edilmez. Aynı adlı dosyanın yeniden eklenmesi de onay yerine geçmez; gerçek tarayıcı kabulü bekler.
- Yerel belge projesi dilimi: iki açıkça seçilen geçici karşılaştırma alanı aynı adlı/numaralı dosyaları ayrı tutar. Geçiş aktif önizlemeyi, aramayı ve bekleyen okuma işini kapatır; geri dönüldüğünde önceki okuma sonucu yeni oturuma geçemez. Ayrım yalnız bu yerel belge paneli kapsamındadır; kalıcı/hesap geneli proje yalıtımı değildir. Sentetik testler var, Windows tarayıcı kabulü bekliyor.

- Yerel belge projesinde arama kapsamı başlangıçta boş. Kullanıcı tek tek kaynakları veya o sırada listelenen belgelerin tümünü seçer; sonradan eklenen dosyalar seçime otomatik dahil edilmez. Seçili dosya kaldırılırsa arama ve kaynak raporu kapsam yeniden gözden geçirilene kadar durur. Kayıt ve ağ yok; gerçek Windows kabulü ayrı.

### Yerel belgelerde tüm sözcüklerle karşılaştırma
- Ekli belgeler karşılaştırmasında "Tüm sözcükler aynı kaynak konumunda" seçeneği, sıradan bağımsız tam sözcüklerin tamamını tek satır/paragraf/sayfa/hücre içinde arar. Tam ifade varsayılanı ve sıralı sözcük eşleşmesi korunur. Yalnız açık projedeki açıkça seçilen kaynaklar aranır; kaynak çıkarılırsa arama ve rapor kapalı kalır.
- Otomatik kanıt: Türkçe büyük/küçük harf, ayrı konumların birleşmemesi, çıkarılan kaynak, JSON kaynak etiketi ve gerçek görünüm denetimi (SSR). Windows tarayıcı etkileşimi ve fiziksel indirme ayrıca doğrulanmalıdır. Ağ, hesap veya yeni kalıcı kayıt yok.
