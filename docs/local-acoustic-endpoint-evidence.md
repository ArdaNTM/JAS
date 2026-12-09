# AURA: konuşma sonunu çevrimdışı ölçme

Bu deneme, gönderilen AURA sürümündeki akustik ses işleyicisinin hangi **örnek**
üzerinde “konuşma bitti” işareti verdiğini ölçer. Üretimdeki 500/700 ms eşiğini
değiştirmez. Gerçek mikrofonu, hoparlörü, “Hey AURA” algılamasını, yankı korumasını,
Türkçe sözcük tanımayı, Ollama’yı veya Antalia sesini sınamaz. Bir saniyelik
sesli sohbet hedefinin kanıtı değildir.

## Yalnız açıkça seçilen kayıtlar

Yalnız bu deneme için kullanma iznin olan kayıtları, seçtiğin yerel bir dizine
koy. Araç dizini taramaz, listede olmayan dosyalara bakmaz. En çok 20 ayrı
WAV dosyası kullanılabilir. Dosyalar tek kanal, 16 kHz, PCM16, ek WAV bölümleri
olmadan ve 2–12 saniye uzunluğunda olmalı. Süre 100 ms’nin tam katı olmalıdır.
Son işaretlediğin sözden sonra en az 800 ms veri bırak. Kişi adı, metin
dökümü veya bağlantı ekleme. Ses dosyaları için kısa ASCII adları kullan.

Aynı dizindeki `ses-etiketleri.json` örneği:

```json
{
  "surum": 1,
  "dil": "tr-TR",
  "yerel_inceleme": true,
  "ornekler": [
    {
      "dosya": "ornekkisa.wav",
      "tur": "kisa",
      "bitisler": [
        {"baslangic": 3200, "son": 7520, "ic_duraklar": []}
      ]
    },
    {
      "dosya": "ornekdurak.wav",
      "tur": "duraklamali",
      "bitisler": [
        {"baslangic": 3200, "son": 22080, "ic_duraklar": [[9600, 16000]]}
      ]
    },
    {
      "dosya": "ortam01.wav",
      "tur": "ortam",
      "bitisler": []
    }
  ]
}
```

Konuşma sınırlarını bağımsız olarak belirle; ölçüm sonucunu görüp etiketi
sonradan ona uydurma. Alanlar zaman değil 16 kHz örnek numarasıdır: 1 ms = 16
örnek. `son` son söylenen örnekten hemen sonraki sınırdır. Bir cümlenin orta
duruşlarını yarı açık aralıklar olarak yaz. `yumusak_son` kısık bitişli tek
konuşma, `ardisik` birbirini izleyen 2–4 konuşma, `ortam` ise hiç etiketli
konuşma sonu bulunmayan ayrı örnektir.

## Çalıştırma

AURA’nın `aura-ui` dizininden, zaten kurulu güvendiğin Chromium ve Playwright
dosyalarının mutlak yollarıyla çalıştır. Araç paket indirmez.

```text
node scripts/local-acoustic-endpoint-evidence.mjs --dizin DIZIN --chromium CHROMIUM --playwright PLAYWRIGHT_INDEX_MJS --onay
```

`--onay`, yalnız seçili yerel kayıtları incelemeye yetkin ve gerekiyorsa diğer
kişilerin izni olduğu anlamına gelir. Bu onay yoksa hiçbir ses dosyası açılmaz.
Aracı çalıştırmak fiziksel bir aygıtı açmaz. Chromium’un çevrimdışı
`OfflineAudioContext` işleyiciyi çalıştırır ve çıktının sıfır olduğunu doğrular.
Ses ayrı bir dosyaya, modele ya da başka bir servise aktarılmaz. Araç yalnız
terminalde sayısal özet verir; seçilen dizinde dosya oluşturmaz. Özet, kaynak
işleyicinin SHA-256 izini ve Chromium sürümünü içerir; dosya adları, örnek
başına zamanlar, kayıt sağlama toplamları, ses ve metin içermez.

## Sonuçları yorumlama

- **Erken bitiş** etiketli söz tamamlanmadan gelen işarettir. İç durakta gelen
  erken bitiş ayrıca sayılır. Rapor, kesilmiş bir sözün sonradan verdiği
  işareti olumlu gecikme örneğine dönüştürmez; çift işaret de aynı şekilde dışarıda kalır.
- **Eksik bitiş** etiketin doğal sonundan sonra, bir sonraki konuşma
  başlamadan önce uygun işaret yoksa sayılır. Gecikme yüzdelikleri yalnız
  tek ve temiz eşleşmeleri kullanır. p95 için en az 20 temiz eşleşme gerekir.
- **Ortam enerji işareti**, ses işleyicisinin bir enerji düşüşü gördüğünü
  gösterir. Yanlış “Hey AURA” algılaması veya yanıt gönderimi anlamına gelmez.
- Örnekteki son sesten işarete kadar geçen süre ses örneği saatiyle
  ölçülür. Mikrofon aktarımı, ses çözme, ilk model cümlesi, TTS ve hoparlör
  buna dahil değildir. Bir sesin düşük enerjili ucu ile gerçek durak arasında
  tek başına RMS hesabı ayrım yapamaz.

Kurulu tarayıcıyla üründeki işleyiciyi gerçekten çalıştıran test:

```text
AURA_TEST_CHROMIUM=CHROMIUM AURA_TEST_PLAYWRIGHT=PLAYWRIGHT_INDEX_MJS node --test tests/acoustic-endpoint-evidence.test.mjs
```

Bu ürün testi yalnız üretilmiş sinyallerle doğru ve yanlış örnekler gösterir.
Ses akışını hızlandıran bir değişiklik önermeden önce izinli gerçek Türkçe
sözlerde, kısık sonlarda ve cümle içi duraklarda ayrı eşik/kalite kanıtı gerekir.

Arayüzün gerçek yerel PCM yolu için, yazılım derlendikten sonra aynı mevcut
tarayıcı yolları ve `AURA_TEST_PYTHON` ile paketli deneme çalıştırılabilir:

```text
node scripts/verify-live-voice-core.mjs --native-endpoint 1280
node scripts/verify-live-voice-core.mjs --native-endpoint 390
```

Bu ikinci deneme seçili kayıtları kullanmaz. Çevrimdışı işleyicinin ürettiği
sentetik paketler sırasıyla gerçek Core’a gider. İşleyicinin gördüğü enerji
tek başına yanıt yetkisi vermez. 400 ms iç durak tek parça kalır; daha uzun
600 ms iç durakta sabit eşik hatalı bir bitiş üretebilir. İkinci durumda
devamın yeni bir uyandırma olmadan modele gitmediği de ayrıca sınanır.
