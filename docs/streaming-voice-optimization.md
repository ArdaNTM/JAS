# Local Turkish spoken replies and Ollama token streaming

AURA retains its provider-agnostic Core inference abstraction and the
PermissionEngine -> MCP Gateway boundary for real TTS execution. No frontend
direct access to Ollama or Piper and no browser remote TTS fallback.

## Voice text preparation

The HTTP/UI assistant's Markdown is *not* a speech transcript. AURA now
normalizes Markdown emphasis/headings/fenced code, hyperlinks, residual URLs,
citation markers, and whitespace before local speech generation. The
normalization is repeated inside the Piper MCP provider to protect other
Gateway callers. Original assistant text and research evidence remain intact.

The browser splits speech into bounded, ordered pieces (up to 700 chars) and
plays them sequentially; it never slices and discards the unsaid remainder.
Outside full-duplex sessions, speech for completed sentences can begin while
Ollama continues generating. With an active full-duplex session, replies of
up to 3900 characters use the existing interruptible SSE player; longer
replies use the ordered direct chunks. Barge-in for the longer direct route
is not yet equivalent to the full-duplex SSE player.

The Piper provider keeps one ONNX voice cached, validates the local `tr_TR`
voice, and accepts bounded optional synthesis tuning through environment
variables: `AURA_PIPER_LENGTH_SCALE` (0.7–1.6, default 0.96),
`AURA_PIPER_NOISE_SCALE` (0.2–1.2, default 0.72), and
`AURA_PIPER_NOISE_W_SCALE` (0.2–1.2, default 0.85).
Parameters come from upstream Piper's [Python API](
https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/API_PYTHON.md).
Natural prosody is still constrained by the specific licensed voice.

## Local model and UI streaming

The Windows launcher sets `AURA_OLLAMA_FAST_MAX_TOKENS=1024` when absent;
the interactive adapter bounds this setting to 128..2048. An explicitly
configured `AURA_MAX_TOKENS` still takes precedence. This trades some
response latency for **complete** multi-point summaries compared with the
previous 384-token default. For longer answers, set `AURA_MAX_TOKENS`
in `core/.env.local` and restart.

AURA's new `/api/assistant/respond/stream` route requires the existing
authenticated principal, reuses the same bounded assistant context,
uses the existing `InferenceService` → runtime → transport chain, and
returns line-delimited JSON tokens. The Ollama HTTP transport requests
`stream=true` and parses bounded NDJSON; thinking traces are not returned.
It does not dispatch MCP tools directly. Errors are generic to the browser
and logged in the Core. On generator cancellation the HTTP stream is closed;
a stream that never sends a terminal completion is rejected.

The UI streams text to the speech queue, so the time to first speech can
improve without waiting for the full answer. Ollama upstream protocol:
https://github.com/ollama/ollama/blob/main/docs/capabilities/streaming.mdx

**Limits:** GitHub CI uses mock local inference and mock TTS, not the Windows
RTX GPU or the real Turkish ONNX voice. The actual end-to-end latency,
naturalness, acoustics and full-duplex interruption remain local acceptance
tests. No specific ChatGPT/Claude/Gemini speed or quality parity is claimed.
The legacy non-streaming endpoint remains available for other API clients.

### Modeli konuşma başlamadan hazırlama (isteğe bağlı)

AURA'nın yerel canlı sesli sohbet akışı, Ollama'ya `think: false` gönderir.
Yazılı sohbette ve diğer işlemlerde modelin mevcut ayarı korunur. Bazı
modeller düşünmeyi kapatamaz; Ollama bu durumda desteklenen en düşük
seviyeyi kullanabilir. [Ollama düşünme seçenekleri](https://docs.ollama.com/capabilities/thinking)

`AURA_LIVE_VOICE_PREWARM=1`, hazır ve açıkça onaylanmış bir **akustik
sohbet** oturumu açıldığında, seçili yerel model için en çok sekiz saniyelik
boş bir hazırlık isteğine izin verir. Mikrofon sesi, metin, sohbet geçmişi,
kimlik veya oturum kimliği gönderilmez. İstek sayfayı bekletmez. İlk canlı
yanıt başlarsa ya da oturum kapanırsa bekleyen hazırlık bağlantısı kapanır.
Ollama hazırlığı tamamlamışsa model beş dakikaya kadar bellekte kalabilir;
AURA ortak bir modeli oturum çıkışında zorla kaldırmaz. Bu seçenek varsayılan
olarak kapalıdır. [Ollama ön yükleme ve bellek süresi](https://docs.ollama.com/faq#how-can-i-preload-a-model-into-ollama-to-get-faster-response-times)

Bunlar bekleyişi azaltmak için kullanılabilecek mekanizmalardır. Yerel
örnek sağlayıcıyla bağlantı ve iptal davranışı test edildi; gerçek model
yükleme süresi, Türkçe yanıt kalitesi ve hoparlörde duyulan uçtan uca
gecikme bu testle ölçülmedi.

### Sesli sohbet için doğrulanmış, ayrı yerel model

Test çekirdeğinde isteğe bağlı olarak `AURA_LIVE_VOICE_LOCAL_MODEL` ve
`AURA_LIVE_VOICE_LOCAL_MODEL_SHA256` birlikte ayarlanabilir. Değerler,
çevrimdışı çalışan güvenilir Ollama'ya **zaten kurulmuş**, sahibi tarafından
incelenmiş bir GGUF modelinin tam adı ve 64 haneli manifest izidir.
AURA model indirmez veya internetten bir model seçmez. Ollama sunucusunu
bulut erişimi kapalı çalıştır; AURA veri göndermeden önce kendi yerel
Ollama kataloğundaki izi denetler, fakat Ollama'nın ağ ayarını değiştirmez
veya denetlemez. [Ollama liste yanıtının resmî biçimi](https://github.com/ollama/ollama/blob/main/docs/openapi.yaml)

İzi veya dosya türü eşleşmeyen, uzak sunucu işareti taşıyan ya da katalogda
birden çok kez görünen seçim kullanılamaz. İlk izin sırasında doğrulama
başarısızsa mikrofon açılmaz. Sonradan model değişirse yalnız sesli istek
reddedilir; başka modele geçilmez. İki değişken de yoksa eski yapı korunur.
Yazılı ve görev istekleri etkilenmez. Ön yükleme ve bu özel sesli sohbet
aynı bağlam sınırını (4.096 belirteç) ve 5 dakikalık bellek süresi isteğini
kullanır. Bu değerler RAM tüketiminin veya yanıt süresinin ölçümü değildir.

### Akustik girişten ilk WAV teslimine kadar cihazsız kabul

Sadece bağımsız çalışma zamanı ve ağ incelemesi tamamlandıktan sonra,
onaylı Nemotron Türkçe akustik akışı ve sabit Antalia profiliyle **ayrı
yerel test çekirdeğinde** çalıştır:

```text
python core/scripts/benchmark_turkish_acoustic.py --base http://127.0.0.1:18132 --after-approved-runtime-review --live-reply --repeats 3
```

Adres, test çekirdeğinin gerçek yerel portu olmalı. Test çekirdeğinin
API anahtarı `AURA_API_BEARER_TOKEN` ortam değişkeninden okunur. Ölçüm
sabit sentetik örneklerle PCM, uyandırma ve tanıma sınırlarını, yerel
sohbetin ilk metnini, ses isteğini ve yalnızca aynı istek ile oturuma
ait WAV olayının istemciye ulaşmasını doğrular. Sesin başlangıcı
WAV içinde ayrı ölçülür; tarayıcı oynatma veya hoparlör ölçülmez.
Rapor ses, döküm, yanıt metni veya oturum kimliği içermez.
`--live-reply` verilmezse önceki tanıma testi çalışır, model çağrılmaz.

Sabit yapay sesi kullanmak yerine altı izinli yerel kaydı da açıkça
seçebilirsin. `--ornek-cumleleri-goster --live-reply` örneklerin kimliğini
ve Türkçe metnini hiçbir bağlantı kurmadan listeler. Her kimlik için
`--onayli-ses KIMLIK=DOSYA` ekle; bu altı kaydın kullanımına ayrı olarak
`--seslerin-kullanimini-onayliyorum` ile izin ver. Kayıtlar en fazla beş
saniyelik, 16–48 kHz, tek kanallı PCM16 WAV olmalı. Yalnız kullanım izni
olan kayıtları seç. AURA mikrofonu açmaz ve rapora dosya adını, kaydı
veya dökümü yazmaz. Ölçüm, klibin sonrasındaki ilk sessiz örnek bloğunu
referans alır. Konuşmacının tam ne zaman sustuğunu veya hoparlörde ne
zaman yanıt duyulduğunu ölçmez.

İlk ve sonraki kabul turları ayrı gösterilir, fakat bunlar otomatik
“soğuk/sıcak model” etiketleri değildir. Konuşma olmadan önce örnek
WAV'lar üretildiği için ses üreticisi zaten ısınmış olabilir. Soğuk ve
sıcak model karşılaştırmasında yalnızca bu iş için ayrılmış örnek
kurulumda modelin bellekteki durumunu bağımsız doğrula. AURA ortak bir
modeli ölçüm için bellekten çıkarmaz. Geçen yazılım testleri yerel
sağlayıcıları taklit eder; gerçek Türkçe kalite veya bir saniye hedefini
kanıtlamaz.

Canlı yerel sohbette sıraya ulaşmışsa bir sonraki cümle, önceki
cümle çalarken tarayıcıda çözülebilir. Çalma sırası değişmez ve sesler
üst üste başlamaz. Durdurma, sessize alma veya eski oturumun kapanması,
önceden hazırlanmış sesi de geçersiz kılar. Kuyruk ölçümünde tampon
hazırlığı, yalnızca çalmayı bekleten bölümü gösterir; hoparlördeki
gerçek aralık bu sayaçla ölçülmez.

Akustik sohbet onaylı ve açıkken **Hey AURA** uyandırmasından sonra
“Sohbeti açar mısın?” veya “Lütfen yazı panelini aç” diyebilirsin.
Bu yalnız gizli yazı panelini açar; modele metin göndermesi veya bir
görev başlatması gerekmez. Olumsuz, alıntılanmış, birleşik ya da AURA'nın
yanıt sesiyle çakışan sözler paneli açmaz. Gerçek mikrofonda uyandırma ile
cümlenin tek nefeste tanınması henüz ölçülmedi.

`--live-reply` ölçümü, tarayıcıyla **aynı** cümle seçme ve tam yanıtı
ses parçalarına bölme kodunu kullanır. Yerel Node.js yoksa ya da depo
kaynaklarına erişilemiyorsa ölçüm başlamaz; eski yaklaşık seçime sessizce
dönmez. Standart cihazsız tanıma testi için Node gerekmez. Ayrı WAV
ölçümünde aynı seçimi `benchmark_turkish_voice.py --browser-exact-segments`
ile kullanabilirsin. Örneğin “Evet.”, “Misket.” ve “1.” yanıtları model
akışı tamamlandığında seslendirilebilir. Ölçüm, yerel seçiciyle gidiş
geliş süresini de içerir; hoparlör süresi veya dil kalitesi değildir.

Onaylı akustik sohbette **Son sesli sohbet yanıtının süreleri** bölümü, son
sesli PCM bloğundan sonraki 500/700 ms sessizlik kuralını, son bloğun
tarayıcıya gelişinden tanınan metne kadar beklemeyi ve metinden tarayıcının
ses oynatmayı kabul etmesine kadar geçen süreyi ayrı gösterir. Ses
olayının gelmesi veya sunucunun isteği onaylaması tek başına oynatma
olarak sayılmaz; yalnız aynı oturum ve istek için Web Audio başlangıç
çağrısı başarılıysa son değer çıkar. Son sesli bloktan bu çağrıya kadar
gösterilen toplam yaklaşık değerdir: worklet'ten ana pencereye geçişi ve
fiziksel hoparlörü ölçmez. Yazı panelini açan yerel komut model yanıtı
olmadığından bu ölçümü oluşturmaz. Değerler yalnızca açık sesli oturumda
görünür; PCM zaman işaretleri sunucuya gönderilmez.

AURA'nın konuşmasını kestiğinde, çekirdek eski ses üreticisinin
kapanmasını beklemeden durdurma olayını yayımlar. Böylece eski durdurma
olayı yeni sesin ardından gelmez. Tarayıcı zaten uyguladığı aynı
durdurmanın gecikmiş veya tekrarlanan olayını yeniden uygulamaz;
başka veya kimliksiz çekirdek durdurmaları geçerli kalır. Bu davranış
yerel HTTP ve olay akışı üzerinden yavaş kapanan yapay bir sağlayıcıyla
denendi; gerçek Piper çalışma süresi ya da fiziksel ses ölçülmedi.
