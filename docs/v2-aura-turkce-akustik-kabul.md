# AURA: Türkçe akustik uyandırma ve tanıma kabulü

Önce bağımsız çalışma zamanı gizlilik/ağ çıkışı incelemesi ve ayrı model onayı gerekir. [Aday yerel tanıma profili](v2-aura-nemotron-turkce-akis.md) ile doğrulanmış [Antalia kadın sesi](v2-aura-kulaklik-ve-antalia.md) hazır değilse araç ses isteği veya oturum açmaz. Araç, mevcut engellenmiş çalışma zamanı denemesini yeniden çalıştırma veya onay yerine geçme yolu değildir. Kurulum, indirme, ağırlık dağıtımı veya lisans kabulü yapmaz.

## Yalnız ayrı ve onaylı cihazsız testte

Onaylanmış Core sayısal loopback adresinde çalışmalı. Var olan test erişim anahtarı yalnız ortamda bulunmalı; dosyaya veya komuta yazılmamalı. Başka açık ses oturumu varsa araç o oturumu kapatmaz, onun için sentez de başlatmaz.

~~~text
python -B core/scripts/benchmark_turkish_acoustic.py --base http://127.0.0.1:18132 --repeats 3 --after-approved-runtime-review
~~~

Komut, Antalia ile kendi sabit yapay örneklerini **bellekte** üretir. Yerel akustik tanıyıcıya 16 kHz tek kanal 100 ms PCM bloklarıyla doğal giriş sırasını taklit eder. Mikrofon, hoparlör, özel ses dosyası, bulut ve sohbet modeli kullanılmaz. Beklenen Türkçe cümleleri veya tanınan metni rapora yazmaz; yalnız kimliksiz deneme numaraları, sayaçlar ve süreler bulunur. Kendine ait test oturumunu kapatır.

- **Olumsuz örnek:** Adın tek başına söylenmesi, üçüncü kişiye AURA'dan bahsedilmesi ve ilgisiz bir Türkçe cümle. Yanlış uyandırma ve komuttan önce açığa çıkan metin ayrı hata olarak sayılır.
- **Olumlu örnek:** Ayrı “Hey AURA” uyandırması ve ardından iki kısa Türkçe cümleden biri. Uyandırma sözü metin olmak üzere dışarı dönmemeli; ara metin gönderilmemeli. Son metin gelmezse veya sabit örneğin kelime hata oranı %25'i aşarsa deneme başarısızdır.
- **Süreler:** Oturum açma; ilk bölümün ilk PCM gönderiminden uyandırma yanıtına kadar geçen süre; uyandırmanın geldiği blok numarası; son WAV içeriğinden sonra ilk ek sessizlik bloğunun gönderimi ile son tanıma yanıtı arasındaki süre; son PCM isteği ve yüzde 95'lik PCM istek-yanıt süresi. Bekleyen/geriden gelen bloklar da sayılır. Giriş saatine göre aralıklı gönderilir, ancak geciken blokları yetiştirmek için sonrakiler art arda yığılmaz.
- **Çıkış:** 0 beş sabit vaka için tüm tekrarlar geçti; 1 bir kalite/yanlış uyandırma vakası kaldı; 2 gizlilik/kurulum/yerel oturum/iletişim engeli var. Altı sabit sentetik örnek, farklı Türkçe konuşmacılar veya gerçek odalar için yaygın doğruluk kanıtı değildir.

Bunlar, kullanıcı sustuktan sonra hoparlörden duyulan ilk anlamlı yanıt, gerçek mikrofon, yankı, CPU/GPU gecikmesi veya 12 GB sunucu kabulü değildir. **Bu geliştirmede gerçek Antalia/Sherpa yürütülmedi.** Gerçek Core oturum/PCM rotası, yerel taklit sağlayıcılarla ve bellekte üretilen sinyallerle sınandı. Tam performans ölçümü bağımsız inceleme sonrası ayrı ortamda yapılmalı; [sesli sohbetin metin/sentez ölçümü](v2-aura-turkce-ses-zaman-olcumu.md) ayrı komuttur.

## Kısa Türkçe karşılıklar: tarayıcı regresyonu

Hazırlık denetiminden ayrı bir yazılım denemesi, “Olur.” ve benzeri kısa ama tamamlanmış bir ilk karşılığın sonraki açıklamayı beklemeden sese ayrıldığını doğrular. Yalnız açıkça kabul edilmiş akustik oturumun ilk parçası bu davranışı kullanır. Sözcük sınırı gelmeden, soru/üç nokta gibi belirsiz biçimlerde veya yazılı/önceki oturum yollarında yeni bir erken oynatma başlatılmaz. Model sınırında yalnız doğrulanmış tamamlanmış karşılık kalır, yarım açıklama okunmaz.

Birleşik aday denetimi gerçek Chromium’da yerel akışı açık tutar, önce “Olur.” ile boşluğu ayrı ayrı gönderir, sonra ilk yapay WAV'ın çözüldüğünü ve sıraya girdiğini görür. Akışın devamını ancak bundan sonra açar; açıklama tam bir kez oynatılır. Bu yazılım kanıtı, Piper süresi, fiziksel hoparlör ya da 12 GB sunucuda uçtan uca gecikme ölçümü değildir.
