# AURA 714: Kulaklıkla araya girme ve Antalia kadın sesi

## Deneysel kulaklık akışı

Sesli sohbette **Kulaklıkla araya girme (deneme)** seçeneği ayrı onay ister. Yalnız bu cihazın loopback adresinde ve aynı adresteki yerel Core, yerel sohbet ve tarayıcı yankı engelleme ayarı uygun olduğunda çalışır. Mevcut normal sohbet ve Sherpa davranışları değişmez.

AURA konuşurken aralıksız yaklaşık 180–280 ms güçlü mikrofon girdisi yanıtı iptal edebilir. Bu, konuşmacıyı tanıyan bir özellik değildir: gürültü veya kuvvetli yankı da yanıtı durdurabilir. Bu yüzden kulaklık dışında kullanılmamalı. AURA konuşurken ya da çakışma bittikten sonra mikrofon en az 450 ms sessiz kalana kadar ses kaydı alınmaz, model bu sesleri görmez. Mikrofon oturumu açık kalır. Yeni tur için **Hey AURA, ...** ile başlayan ayrı bir cümle gerekir. Uyandırma sözü dışındaki ortam konuşması tarayıcıdaki metin filtresine kadar yerel STT tarafından işlenebilir ama sohbet modeline gitmez; kayıt tutulması bu özelliğin parçası değildir. Tuşla **Kes ve dinle** kullanılabilir.

Kısa ifadede bitiş için 500 ms, uzun ifadede 700 ms sessizlik beklenir (önceki yol 850 ms). Bu, gerçek algı doğruluğu veya toplam sohbet gecikmesi ölçümü değildir. Konuşurken kesme, sonradan devam eden bağlam, yankı ve yanlış kesme oranı gerçek kulaklık/mikrofonla ve Windows'ta doğrulanmadı.

## Antalia: yerel kadın sesi profili

[Aktif model sürümü](https://huggingface.co/ozgurguler/piper-tr-antalia-medium/tree/22b2a016887632416c2a5fb2de515c3957077e47), Özgür Güler; model ağırlıkları [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Eğitim kaynağı [Antalia (Patientdesk.ai), Antalia Turkish single-speaker scripted speech](https://huggingface.co/datasets/cloud0day3/antalia-voice-corpus), CC BY 4.0. Yayımlayan, profesyonel bir Türkçe kadın seslendirmenin izinli kayıtlarını kullandığını belirtir. Model kartında bildirilen değişiklikler: 24 → 22,05 kHz örnekleme; metin normalizasyonu; uyuşmayan kesitleri çıkarma; 20 örneği ayrı tutma. Başlangıç modeli: Bryce Beattie'nin MIT lisanslı Piper ağırlığı, Keith Ito/Linda Johnson LJ Speech (kamu malı). [Piper motoru](https://github.com/OHF-Voice/piper1-gpl) ayrı GPL-3.0 lisanslıdır. Üretim yapay sestir; gerçek insan kaydı gibi sunulmaz veya bir kişinin kimliğini taklit etmekte kullanılmaz.

`AURA_TTS_PROVIDER=piper`, `AURA_PIPER_VOICE_PROFILE=antalia`, `AURA_PIPER_MODEL_PATH` ve `AURA_PIPER_CONFIG_PATH` gerekir; yalnız sabit SHA-256'lı iki dosya yüklenir. Başka kadın/erkek sese sessizce geçilmez, dosyalar otomatik kurulmaz. Dış MCP çalıştırıcı ile bu profil değiştirilemez. Yayımlayanın trnorm kaynağı ölçüm ortamında erişilemedi; mevcut AURA ölçü ve para normalleştirmesiyle Piper'ın Türkçe işleyicisi kullanılır. Tarih, saat ve tonlama eşdeğerliği iddia edilmiyor.

**Önceki cihazsız test:** Gerçek MCP 2.0.0 stdio + Piper 1.9.0 CPU yolu 22.050 Hz mono PCM16, ses içeren yapay Türkçe WAV üretti. Başlangıç/model hazırlama 1.264 ms; ilk WAV sonucu 103,6 ms; 9 sıcak TTS isteği p50 166,8 ms / p95 195,9 ms; WAV çözme/geçerlilik kontrolü 0,3–0,6 ms. Bunlar yeniden ölçülmedi, konuşma tanıma/Ollama/çalma veya 12 GB sunucu uçtan uca ölçümü değildir. 1 saniye hedefi için gerçek cihazda son kullanıcı sesi → ilk anlamlı duyulan çıktı, yanlış kesme ve uyandırma ölçülmelidir.
