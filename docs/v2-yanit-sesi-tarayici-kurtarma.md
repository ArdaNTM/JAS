# Yerel görüşmede kesilen yanıt sesi

Yerel görüşmede Core'dan gelen bir yanıtın sesi tarayıcıda çözülemez veya
oynatma bitti bildirimi gelmezse sıradaki yanıt sessizce takılı
kalabiliyordu. Tarayıcı artık ses arabelleğini beş saniyede hazırlayamazsa
o oynatmayı bırakır. Başlamış oynatma için süre ses uzunluğu ve oynatma
hızına göre hesaplanır; ses çıkışı kesilirse bitişi beklemeden bırakılır.
Yanıtın metni açık kalır, mikrofon oturumu bu nedenle kapatılmaz ve
kesilen ses kendiliğinden yeniden başlatılmaz. Sesi durdurmak eski
hazırlığı ve sırasını iptal eder; sonradan ulaşan arabellek ses başlatmaz.

Yerel testlerde gerçek tarayıcı oynatma sıralayıcısı sentetik Web Audio
ve kontrollü saatle çalıştırıldı. Geç çözülen ilk yanıtın sıradakini
engellemediği, kesilme/kayıp bitiş bildirimi sonrası kaynak temizliği ve
durdurmadan sonra yeni yanıtın oynatılabildiği doğrulandı. Bu test
hoparlörden duyulabilir ses, fiziksel mikrofon, Windows tarayıcısı veya
Core hesaplamasının iptal edildiğini doğrulamaz. Windows kabulü:
Türkçe bir yanıt seslendirilirken ses çıkışını değiştir; kesilme bildirimi
görünürse metin açık kalmalı ve ses dönünce yeni bir yanıt oynatılabilmeli.
