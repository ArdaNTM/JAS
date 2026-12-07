# Yerel görev planlamasında kimlik doğrulama tanısı

Core için hazır bilgisi, yerel model hizmetine erişilebildiğini gösterir; arayüzün görev planlaması için kimliği doğrulanmış olduğu anlamına gelmez.
Yerel Windows kabulünde arayüz ve çekirdek ayrı test kopyasında açıldı. Model hizmeti hazır olsa da mavi ev isteği 503 döndü.
Korunan `/api/tasks/plan` yolu, kimlik doğrulaması yapılandırılmamışsa planlayıcıya ulaşmadan isteği reddeder. Arayüz bu belirli durumu Türkçe açıklar; hata kaydında istek kimliği kalır.
Diğer hizmet, izin veya doğrulama hataları kendi durumlarını korur. Otomatik yeniden deneme ya da görev başlatma eklenmedi. Yerel lamba ve oyuncak robot örnekleri ayrı kalır.
Üretim API yordamının testi Core’un hata sözleşmesini taklit eder. Gerçek Windows oturumunda düzeltme, dış sağlayıcılar ve sensörler yeniden doğrulanmadı.
