# AURA V2 geliştirme sırası

Yeni ana yol haritası önceki V2 kapsamını tamamlar. Aşağıdaki dilimler ayrı ayrı planlanır; mevcut 117 V1 yeteneği tekrar geliştirilmez. [Kabul kaydı](AURA_V2_ACCEPTANCE_LEDGER_TR.md) uygulama ve kanıtı ayrı tutar.

| Sıra | İş akışı | İlk gözden geçirilebilir çıktı |
|---|---|---|
| P0 | Kararlılık, güvenlik, bağımlılıklar ve sürüm | Güncel ana dal, açık PR ve adayların mimari, özellik kayıtları, entegrasyon, test ve tekrar denetimi; kritik eksiklerin listesi. |
| P1-A | Profesyonel 3B mimari | Mevcut sahne, geometri, etkileşim, biçim ve kalıcılık haritası; küçük yerel Blender/CAD/OpenUSD seçenek matrisi; tipli ve izinli sahne işlemleri tasarımı. |
| P1-B | Türkçe sesle düzenlenebilir çok parçalı 3B | Kararlı parça kimlikleri, bağlama göre komut, belirsizse soru, güvenli parametre ve geçmiş; zararsız sivil veya işlevsiz dekoratif modelde gerçek önizleme/düzenleme ve GLB/STL turu. |
| P1-C | Görsel kalite, yeniden oluşturma ve doğrulama | Kaynaklı çok açılı yeniden oluşturma; ölçülen/tahmin edilen/bilinmeyen ayrımı; CAD, malzeme, ışık, animasyon/fizik, geometri kontrolü, düzeltme ve tekrar dışa aktarma. En az 50 tekrarlanabilir zararsız kıyas görevi; ölçülmemiş eşdeğerlik iddiası yok. |
| P1-D | Astral HUD | Özgün görsel kimlik, gerçek durumlar, panel yerleşimi, çoklu ekran ve azaltılmış hareket; ölçülebilir performans. |
| P1-E | Nirvana Voice | Akan Türkçe konuşma, ilk metin/token/ses, kesme, yankı ve doğal telaffuz; WER ve gecikme gerçek girişten ölçülür. |
| P1-F | Evolution V2 ve uzun görevler | Lisanslı kamu kaynağı → eksik yetenek → yalıtılmış uygulama, test ve taslak PR. Gerçek gözlem ekranı, kayıtlı görev durumu, güvenli devam ve savunmacı kurtarma. |
| P2 | Sahip erişimi ve biyometri | Platform kimlik doğrulaması, canlılık, açık cihaz ve kayıt izni; Passkey yerine biyometri kullanılmaz. |
| P3 | Birleşik zekâ | İzinli ekran/görsel, Creative Studio, proje ve kaynaklı bilgi, güvenli Digital Twin ve gerçek sistem durumu; yaklaşık sonuç mühendislik sertifikası değildir. |
| P4 | Çoklu cihaz | Önce kararlı Windows; sonra ortak Core, cihaz bazlı erişim/süre/iptal, bağlam ve görev devri. Doğrudan açık Core erişimi yok. |

Her çalıştırma için hedef üç bağımsız, anlamlı ve test edilmiş **taslak PR**. Kaliteyi karşılamayan çalışma sırada kalır; ana dala kendiliğinden birleştirilmez. Plan, araştırma, mimari onay, uygulama, otomatik/integrasyon testi, Owner doğrulaması, inceleme, birleştirme ve yayın ayrı durumlardır. Donanım veya Owner adımı beklerken başka dilimde devam edilir. İlgili her özellik için doğal Türkçe arayüz ve ses kabulü zorunludur.
