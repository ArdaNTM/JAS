# AURA: Ayrı yerel Türkçe akışlı tanıma adayı

AURA'nın mevcut izinli PCM inceleme akışına **ayrı bir yerel Türkçe tanıma profili** eklendi. Varsayılan kurulum veya mevcut İngilizce Sherpa profili değişmedi. Antalia kadın sesi ayrı sentez sağlayıcısı; bu değişiklik başka sese geçmez. Türkçe akış henüz kurulu ya da gerçek konuşmayla onaylı değildir.

## Bağımsız onay olmadan çalıştırılmaz

- Çalışma zamanı için **bağımsız gizlilik ve ağ çıkışı incelemesi** yapılmadan, doğrulanmış yerel kurulum onayı verilmeden bu profil kapalı kalır. Uygulama bu incelemenin yerine geçmez; onay ayarı varsayılan olarak kapalıdır. Mesaj veya otomatik kurulum bu onayı veremez. Daha önce engellenen ONNX çalıştırma denemesi yeniden yapılmadı ve atlanmadı.
- [NVIDIA model kartı](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b) Türkçe (tr-TR) desteğini ve **OpenMDW 1.1** model lisansını belirtir. Model lisansı, [Sherpa çalışma zamanı](https://github.com/k2-fsa/sherpa-onnx) ve ayrı akustik uyandırma modelinin koşullarından ayrıdır. Bu çalışma hiçbir kişi adına lisans kabul etmedi; dağıtımda ağırlık veya ikili dosya yok.
- Uyumluluk için [Sherpa sürüm notlarında](https://github.com/k2-fsa/sherpa-onnx/blob/master/CHANGELOG.md) çok dilli desteğin başladığı 1.13.3'ün yanında ONNX yeniden dışa aktarımı ve greedy streaming düzeltmelerini içeren 1.13.5 ve sonrası aranır. Hangi sürümün çalıştırılabileceğine, bu alt sınırdan bağımsız olarak gizlilik incelemesi karar verir.
- [Sherpa Nemotron belgeleri](https://k2-fsa.github.io/sherpa/onnx/nemo/nemotron-streaming.html) ayrı 80, 160, 560 ve 1.120 ms INT8 modelleri tanımlar. 160 ms başlangıç adayı olabilir; Türkçe doğruluk ve CPU yükü test edilmeden kısa parça boyutu varsayılan yapılmaz.

## Yalnız ayrı kabul ortamı için yapılandırma sözleşmesi

Sahip onayları ve bağımsız test tamamlanmadan uygulanmamalıdır. Türkçe aday seçiminin adı `nemotron-tr`; normal tanımanın adı `legacy-en`. Var olan ayrı etkinleştirme ve model lisansı kontrollerinin yanı sıra bu profil için ayrı çalışma zamanı gizlilik onayı ve incelemede doğrulanan **tam kurulu sürüm** gerekir. Çalışma zamanı güncellenirse profil yeni inceleme olmadan açılmaz. KWS ve ASR için mutlak yerel yollar, farklı encoder/decoder/joiner/token dosyaları ve KWS dosyasında `@HEY_AURA` etiketi gerekir. [Sherpa uyandırma biçimi](https://k2-fsa.github.io/sherpa/onnx/kws/pretrained_models/index.html) uyarınca telaffuz tokenları seçilen KWS modeline uygun olmalıdır; etiket tek başına yeterli değildir.

Tarayıcı mikrofonu almadan önce, doğrulanmış yerel oturum açılışında KWS/ASR çalışma zamanı hazırlanır. Python ortamı [akış bazlı set_option](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/python/csrc/online-stream.cc) ile dili `tr-TR` olarak seçemiyorsa oturum açılmaz. [C++ ve C sonuç API'lerinde](https://k2-fsa.github.io/sherpa/onnx/c-api/html/online_asr.html) sonuç yapısı bulunur; kamuya açık [Python tanıyıcısı](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/python/sherpa_onnx/online_recognizer.py) ve [Python uyandırma sarmalayıcısı](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/python/sherpa_onnx/keyword_spotter.py) düz metin döndürür. Her iki biçim tanınır. Onay veya model eksikse Türkçe seçim başka tanıyıcıya sessizce düşmez.

Uyandırma sonucu yalnız tam Hey AURA etiketiyle geçer; uyandırma sesi ASR'ye tekrar verilmez. Kısmi metin tarayıcıya çıkmaz; son metin yalnız inceleme taslağıdır. Görev, sohbet modeli ve kamera otomatik başlamaz.

**Doğrulama:** Gerçek FastAPI oturum ve PCM girişleri, Python API'sini taklit eden yerel sağlayıcı ve yapay PCM ile doğrulandı. Hiçbir ONNX örneği, cihaz mikrofonu veya gerçek ağırlık ile çalıştırma yapılmadı. 12 GB sunucu, Türkçe doğruluk, yankı, yanlış tetikleme ve bir saniye hedefi doğrulanmadı.
