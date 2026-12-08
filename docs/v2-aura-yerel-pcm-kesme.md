# AURA: Yerel PCM kaydında kesme ve cümle bitişi

Cihazda açıkça başlatılan Sherpa uyandırma/inceleme oturumunda, tarayıcı artık sesin bitişini ekranın yeniden çizilmesine göre değil **16 kHz ses örneği sayacına** göre belirliyor. 100 ms'lik blok devam ediyor; kısa konuşmada art arda beş, uzun konuşmada yedi sessiz blok sonunda son blokla ses bitişi aynı istekte gönderiliyor. Önceki 850 ms renderer zamanlayıcısının yerine nominal 500/700 ms ses tamponu var. Bu, Türkçe tanıma hızında veya ilk duyulan yanıtta doğrudan 350 ms kazanç ölçüldüğü anlamına gelmiyor.

Mikrofon gürültüsü ve yüksek ses düzeyi tek başına oynatmayı kesmez. Yalnız yerel akustik sağlayıcı bir uyandırmayı doğrularsa ve tarayıcı yankı engellemeyi açık bildirirse mevcut yanıt kesilebilir; cihaz kullanıcı tarafından kapatılmadıkça mikrofon açık kalır. Yankı engelleme doğrulanmadıysa çalma kesilmez. Akustik sağlayıcının doğrulamadığı veya yarım ses metni incelemeye eklenmez; tamamlanan metin yalnız inceleme taslağıdır, sohbet modeline veya göreve otomatik gönderilmez.

Bozuk, kopuk veya yetişmeyen PCM akışı kalan sesi göndermez: mikrofon ve tarayıcı kaynakları kapatılır, sıradaki veriler ve gecikmiş yanıtlar atılır. Yeni mikrofon oturumu açık onay ister. Yalnız cihazın loopback uygulaması kullanılabilir. Normal sesli sohbet, Antalia kadın sesi profili, Sherpa'nın mevcut model/lisans seçenekleri ve yazılı sohbet değişmedi.

**Doğrulama:** Uygulamanın gerçek AudioWorklet kodu üretilmiş PCM ile, gerçek ses oturumu arayüz kodu da yerel sağlayıcı örneğiyle denendi. Ses kartı açılmadı; gerçek akustik tanıma, Türkçe Sherpa modeli, canlı yankı, hoparlör sesinin duyulduğu an ve bir saniye hedefi doğrulanmadı.
