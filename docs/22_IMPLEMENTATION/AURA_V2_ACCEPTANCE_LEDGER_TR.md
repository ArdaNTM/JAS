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

### Tek seferlik yerel hatırlatma
- Zaman kuralında “Bir kez”, seçili gün/saat dilimi için tek tarihi önizler. Kullanıcı ayrıca oturum hatırlatmasını başlatırsa görünür HUD bildirimi en fazla bir kez gelir, sonra kural durur. Uygulama dışında çalışmaz, bildirim biriktirmez ve disk/ajanda işlemi başlatmaz.
- Otomatik kanıt: geçersiz/geçmiş tarih, yaz saati boşluğu ve yinelenen saat, uyku sonrası geç bildirim, manuel durdurma ve panelin gerçek SSR girişi. Gerçek Windows takvimi/uyku ve tarayıcı etkileşimi bekliyor.

### Türkçe cümleden yerel hatırlatma taslağı
- Araçlar → Zaman kuralı taslağı: “Yarın saat 09:00’da günlük özeti hatırlat” ve sınırlı bugün / her gün / her sabah / hafta içi benzerleri, seçili saat dilimine göre yalnız düzenlenebilir alanları doldurur. Tarihleri önizlemek ve daha sonra yerel hatırlatmayı başlatmak ayrı adımlardır. Cümle veya çalıştırma ayarı saklanmaz; herhangi bir görev otomatik çalıştırılmaz.
- Otomatik kanıt: Türkçe büyük harf / kesme işareti, Berlin–UTC yerel gün farkı, yaz saati geçişi, geçersiz/belirsiz girdi ve gerçek panelin SSR girişi. Fiziksel Windows etkileşimi doğrulanmış değildir.
