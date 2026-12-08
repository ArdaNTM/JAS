# Yerel sesli sohbette bekleme, iptal ve ölçüm

AURA'nın normal yazılı sohbeti, görev çalıştırma ve gözden geçirmeli ses akışı
değişmez. Bu sınırlar yalnızca aynı yapılandırılmış, yerel Ollama modeliyle
işlenen gerçek zamanlı sesli sohbet metni için uygulanır. Sağlayıcı, uyandırma
sözü, mikrofon izni ya da Türkçe kadın ses profili değiştirilmez.

- Aynı anda Core üzerinden bir canlı konuşma isteği modele gönderilir ve bir
  istek bekleyebilir. İkisi de doluysa yeni bir birikme oluşmaz. Mevcut ortak
  asistan kapasitesi aşılmaz. En fazla bir saniyelik kabul süresinden sonra
  meşgul olduğu bildirilir; bu süre bir saniyede yanıt garantisi değildir.
- Model isteği başladıktan sonra boş olmayan ilk metin için 12 saniye, daha
  sonraki metin parçaları arasında 6 saniye ve tüm model işlemi için 26 saniye
  üst sınırı vardır. İlk parça bir sözcüğün bölümü olabilir. Boşluk ya da
  düşünme parçaları bu süreleri uzatmaz. İstemci ayrıldığında veya sınır
  dolduğunda yerel bağlantı iptal edilir; otomatik tekrar yapılmaz. Bağlantının
  kapanması, her Ollama sürümünün model yuvasını aynı anda boşalttığını
  kanıtlamaz.
- AURA önceki yanıtta henüz seslendirmeye başlamamışsa, aynı akustik
  oturumda yeni bir “Hey AURA” çağrısından sonra kabul edilen son cümle
  bekleyen yanıtın yerini alabilir. Ortam konuşması, yalnız uyandırma sözü,
  taslak metin, yazılı sohbet/görev veya çalmaya başlamış yanıt bu yolla
  değiştirilmez. Önceki konuşma bağlantısı kapatılır; daha sonra ulaşıp
  yeni yanıtı bozabilecek bir oturum geneli durdurma isteği gönderilmez.
  Yerine yenisi gelen veya başarısız olan akustik tur sohbet bağlamına katılmaz.
- “Yerel sohbet modeli ölçümleri” yalnız açıkça okunduğunda alınır; cihazı
  veya modeli başlatmaz. Ayrı, kimliği doğrulanmış yerel sahip isteğidir.
  Örnekler Core RAM'inde bulunur, kaydedilmez; son 32 uygun örnek ile sayısal
  sonuç adetleri tutulur. İstek kimliği, konuşma içeriği, ses ve model dosya
  yolları kayıtlara eklenmez.
- Ollama yalnızca tamamlanan isteklerde varsa yükleme/girdi işleme/üretim
  sürelerini bildirir. Bu değerler [Ollama'nın API sayaçlarıdır](https://docs.ollama.com/api/chat)
  ve ilk sesin ölçümü değildir. Eksik/bozuk sayı “ölçüm yok” sayılır.
  Ön yükleme yanıtının doğrulanması o anda ACK alındığını gösterir;
  bellekte kaldığını, ses kalitesini veya yanıt hızını doğrulamaz.

## Donanımsız doğrulama

```sh
cd core
PYTHONPATH=src python -m pytest -q tests/test_live_voice_turn_governor.py tests/test_live_voice_warmup.py tests/test_streaming_speech_inference.py
cd ../aura-ui
node --test tests/live-voice-status.test.mjs tests/early-reply-speech.test.mjs tests/acoustic-live-conversation.test.mjs
npm run build
```

Core testleri gerçek FastAPI/HTTP ve sayısal loopback kullanır; Ollama yanıtı
repo içindeki sentetik test sağlayıcısından gelir. Tarayıcı testi gerçek AURA
üretim önizlemesini kullanır ve fiziksel giriş/çıkış, TTS veya model çalıştırmaz.
`aura-ui/tests/browser/acoustic-replace-waiting-turn.mjs` başlığında yerel
Chromium/Playwright çağrısı bulunur. Bu iki test sürüm ve iptal davranışını
doğrular; 12 GB sunucu, gerçek Türkçe tanıma/ses kalitesi ve yaklaşık bir
saniyede ilk anlamlı duyulan yanıt ayrı kabul ölçümleridir.
