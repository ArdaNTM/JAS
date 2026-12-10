# AURA: Türkçe ses zincirini cihaz açmadan ölçme

Araç uygulamanın gerçek HTTP girişlerinden geçer: doğrulanmış Antalia kadın sesiyle üç sabit örneği üretir; yerel Türkçe STT ile çözer; bulunan metni **yalnız sohbet**, boş geçmişle ve araç kullanmadan Ollama'ya yollar; ilk seslendirilebilir cümleyi model yanıtı tamamlanmadan ayrı bir HTTP isteğinde Piper'a verir. Dosya, mikrofon, hoparlör, ortam konuşması ve dış ağ girişi yoktur. Kurulum, indirme veya farklı bir sese otomatik geçiş yapmaz.

## 12 GB sunucuda ayrı deneme

1. [Ayrı Windows kabul profili](v2-ayri-windows-kabul-calistirma.md) gibi yeni bir test çalışma alanı ve yalnız loopback Core kullan. Ana kurulumun ayar veya veri dizinlerini kullanma. Windows veya Linux olabilir; Python 3.13, Core, Ollama ve yerel modeller önceden hazır olmalı. Test AURA_API_BEARER_TOKEN değerini ölçüm komutuyla aynı oturumun ortamına al; komuta, loga veya rapora yazma.
2. Mevcut offline ayarlara [Antalia profili](v2-aura-kulaklik-ve-antalia.md) ekle: AURA_TTS_PROVIDER=piper, AURA_PIPER_VOICE_PROFILE=antalia, sabitlenmiş ONNX/JSON için açık mutlak yollar. Dış sağlayıcılar kapalıysa AURA_ISOLATED_PIPER_REPLY_ENABLED=1; STT paketi için AURA_STT_MODEL_PATH. Ollama adresi AURA tarafında sayısal loopback olmalı. AURA_STT_DEVICE=cpu ile CPU denemesini ayrı yap; Ollama donanım seçimini kendi yerel yapılandırmasında ayrıca doğrula, CLI etiketi ayar uygulamaz. 12 GB sistem belleği olması GPU/VRAM veya çekirdek sayısını garanti etmez.
3. Başka iş yükü çalışmazken, test Core'un gerçekten açıldığı portla çalıştır:

~~~text
python -B core/scripts/benchmark_turkish_voice.py --base http://127.0.0.1:18132 --trials 15 --runtime-label cpu --modeled-end-ms 500
~~~

Aynı makinede ve aynı modellerle 850/700/500 ms bütçeleri ayrı etiketle. Bellek sınırı kapsayıcıda Linux cgroups v2 tarafından görünüyorsa raporlanır; okunamıyorsa boş kalabilir. Model kimlikleri, gerçek GPU kullanımı, CPU kotası/çekirdekler ve kurulum sürümü CLI ile değişmez; sonuçları karşılaştırırken bunları ayrı test notunda kaydet. Çıkış kodu 0 tüm turlar başarılı, 1 bazı turlar başarısız, 2 konfigürasyon/başlangıç engeli demektir.

## Sonuç ne demek?

| Alan | Ölçtüğü |
|---|---|
| stt_http_ms | Hazır örnek ses gönderimi → tanınan metin; yükleme, çözme ve yerel HTTP dahil |
| stt_word_edits / fixture_word_count | Sabit sentetik örneğe göre Türkçe kelime hata hesabı; insan konuşmasının doğruluğu değil |
| llm_first_text_ms | STT yanıtından ilk metin parçasına; yerel HTTP, model ve kuyruğu birlikte |
| llm_first_speakable_ms | İlk cümlenin (gerekirse kısa son parçanın) senteze aday olması |
| llm_done_ms | Sohbet akışının tamamlanması |
| tts_http_wav_ready_ms | İlk cümle isteği → doğrulanacak WAV'ın hazır olması |
| post_clip_to_wav_ready_ms | STT başlamadan ilk cümlenin WAV'ının hazır olduğu ana kadar |
| wav_signal_onset_ms | WAV içinde art arda iki 10 ms pencerede eşik üstü enerji; kelime/anlam tespiti değil |
| modeled_first_signal_ms | Seçilen bitiş bütçesi + yukarıdaki HTTP zinciri + WAV içi başlangıç; **hoparlörde duyulan süre değil** |

Rapor yanıt metnini, tanınan metni, sesi veya kimlik bilgilerini yazmaz. İlk tur p50/p95 özetinden ayrı kalır; örnekleri üretmek TTS'yi zaten ısıtır, bu yüzden ilk tur soğuk Core/Piper açılışı sayılmaz. Başarısız turlar gizlenmez ve yüzdeliklerden çıkarılır; az sayıda başarılı turla p95 genellenmemelidir. Canlı mikrofonda Türkçe doğruluk, yankı, araya girme, tarayıcı tamponlaması ve ilk **anlamlı işitilen** sese kadar süre doğrulanmaz. Yaklaşık bir saniye hedefini yalnız gerçek cihazda, açık kullanıcı onayıyla, kulaklık/hoparlör ve çalışma yükü koşulları belirtilerek yapılan ölçümle karşılanmış say.

Şimdiki otomatik doğrulama: gerçek loopback TCP'de komut satırı → HTTP akış sözleşmesi ve erken TTS örtüşmesi test sağlayıcılarıyla geçti; bu testlerden model performansı çıkarılmaz. Daha önceki gerçek CPU Antalia WAV ölçümü ayrı belgede; 12 GB sunucuda tam zincir henüz çalıştırılmadı.

## Normal sohbetle kontrollü karşılaştırma

Ölçüm varsayılan olarak canlı sesin kısa istemini kullanır. Aynı komutu `--standard-conversation` ekleyerek tekrarla; rapordaki `conversation_prompt_profile` iki koşulu ayırır. Tarayıcıda bu kısa yol yalnızca etkin bir ses oturumundan gelen canlı yanıtta kullanılır. Yazılı sohbet, görevler ve eski istemciler aynı kalır. İki koşulda aynı modeli, seçenekleri, sunucuyu ve sentetik girdileri kullan; model yükleme etkisini dengelemek için sıralamayı dönüşümlü değiştir.

Canlı istem ilk cümlede doğrudan yanıt istemek için kısaltıldı. En fazla son iki tamamlanmış konuşma turu ve toplam 1.200 geçmiş karakteri yerel modele gider; önceki mesajlar kesilip yarım gönderilmez. Yeni soru aynen korunur. Yanıt üst sınırı 160 tokendir, daha küçük mevcut kurulum sınırı korunur. Harici araştırma, kişisel hafıza ve araç bağlamı canlı ses yoluna eklenmez. Model ve Antalia profili değişmez.

Bu değişikliğin otomatik HTTP testi gerçek Core'da, yalnızca yerel test metni sağlayıcısıyla yapıldı. Test verisinde daha küçük istek gövdesi ve daha kısa yanıt sınırı doğrulandı; gerçek modelde hız veya doğallık kazanımı ölçülmedi.

## Uzun süre arada bekleyen açık sesli oturum

İsteğe bağlı `AURA_LIVE_VOICE_KEEP_WARM=1`, yalnız `AURA_LIVE_VOICE_PREWARM=1` ve
sürümü ile SHA-256 değeri açıkça tanımlanan yerel Ollama modeli birlikte varsa
etkin olur. Varsayılanı kapalıdır. Başlangıç onayı ve Core’un gerçekten
kabul ettiği ilk onaylı yerel ses paketi olmadan hazırlık başlamaz.

- Yeni bir hazırlık, beş dakikalık yerel hazır tutma isteğinin bitimine yakın
  ve en az üç ardışık **hitap algılanmamış** paket geldikten sonra denenir.
  Bu, ortamın sessiz olduğu veya mikrofon dışı bir cihazın çalıştığı iddiası
  değildir; ses veya metin hazırlık isteğine eklenmez.
- Başarılı etkileşim hazırlığı yeniden erteler. Model kataloğu doğrulanamazsa
  veya boş hazırlık isteği başarısız olursa en az 90 saniye yeniden denenmez.
- Arkada zamanlanmış bir model isteği yoktur. Paket akışı durursa ya da oturum
  kapanırsa hazırlık tetiklenmez; süren isteğin iptali yalnız kendi oturumuna
  bağlıdır. Yeni hitap, bekleyen isteğin önüne geçer.
- Hazırlık yanıtı modeli veya cihazı doğrulanmış saymaz. Her gerçek hitap için
  onaylı sürüm ve özet ayrı ayrı kontrol edilir. Bu akış yalnız sayısal yerel
  adresle çalışır; başka model, sunucu, indirme, token veya yönlendirme yoktur.

Otomatik deneme, gerçek loopback Core ve sağlayıcı protokolü ile yalnızca sabit
boş hazırlık ve gerçek cevap sırasını ölçer. 12 GB sunucunun gerçek Türkçe
yanıt süresi veya bellek kullanımı bundan çıkarılmaz. Soğuk ve uzun aradan
sonraki ilk yanıtı bu ayar kapalı/açık olarak aynı modellerle ayrıca ölç.

## İlk “Hey AURA” için tekrarlanan Türkçe akış kurulumu

Türkçe Sherpa profili açılırken yerel çalışma zamanı ve dil seçimi için
oluşturulan boş tanıma akışı, tanınan ilk kesin “Hey AURA” hitabında tek
sefer kullanılır. Hitaptan önceki ses ve hitap paketinin kendisi bu akışa
verilmez. Akış ses işledikten sonra yeniden kullanılmaz. Sonlandırılmış
boş akışın yenilenmesi başarısız olursa o tur dinlemede kalmaz.

Yerel Core HTTP testinde ikinci kurulum bilerek bekletildi. İlk hitap,
konuşmanın bitişi aynı pakette gelse de bu ikinci kurulumu beklemedi.
Test tanıma sağlayıcısı taklittir; fiziksel ses gecikmesi, donanım kazancı
veya bir saniyelik Türkçe yanıt doğrulaması değildir.
