# Görüntü stüdyosunu gerektiğinde yükleme

Görüntü stüdyosunun altı yerel aracı ilk AURA ekranına yüklenmez. İlk Görüntü sekmesi açılışında tek modül olarak getirilir. Modül beklerken Türkçe durum, açılamadığında Türkçe hata görünür; sekme geçişi ve paneli kapatma çalışmaya devam eder. İlk açılıştan sonra aynı panel oturumu içinde stüdyo oluşturulmuş halde kalır; sekme değiştirmek taslağı silmez. Panel tamamen kapanınca bekleyen parça ve raf ses önizlemeleri, modül henüz yüklenmediyse de temizlenir. Ayrı dosya seçme, ekran yakalama, görev gönderme ve parça uygulama onayları değişmedi.

Ölçüm: aynı Node, kilitli bağımlılıklar ve `npm run build -- --manifest` ile temel aday `05392f24914497afe6eefd1bb6b773e69f0c3c4e` ve bu değişiklik derlendi. `dist/.vite/manifest.json` içindeki `index.html` girdisinden başlayıp yalnız `imports` anahtarlarını özyinelemeli takip ettik. Çıkan eşsiz JS dosyalarını tek tek `node:zlib gzipSync` ile sıkıştırıp baytları topladık; `dynamicImports`, CSS, HTML ve worker dosyaları toplama dahil değil.

| Üretim JS ölçüsü | Önce (bayt) | Sonra (bayt) |
| --- | ---: | ---: |
| İlk JS giriş dosyası | 512.243 | 421.824 |
| İlk statik JS grafiği | 1.230.952 | 1.140.533 |
| İlk statik JS grafiği, gzip | 353.725 | 328.339 |
| Ayrı Görüntü stüdyosu modülü, gzip | — | 28.404 |

Bu örnekte ilk statik gzip grafiği 25.386 bayt (%7,18) küçüldü ve Vite’ın 500 kB JS parça uyarısı kayboldu. İlk Görüntü ziyareti ayrı modülü yükler. Bu derleme çıktılarının gzip karşılaştırmasıdır; sunucunun gerçek aktarım sıkıştırmasını ölçmez; gerçek Windows açılış gecikmesi, GPU, bellek ve duyulan/algılanan hız ölçülmedi. Türkçe yükleme ve sekme sınırı gerçek Vite sunucu görünümünde otomatik sınandı; canlı Windows kullanıcı etkileşimi bekliyor.
