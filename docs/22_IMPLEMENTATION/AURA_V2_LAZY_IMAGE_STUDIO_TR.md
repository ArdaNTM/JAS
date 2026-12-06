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

## Üç eksenli Türkçe konum komutuyla birlikte aday

Aynı Node, kilitli bağımlılıklar ve yukarıdaki ölçüm yöntemiyle, konum komutlu temel aday `770d5bc9a3247af430568f0ed40b31afc3874fce` ile stüdyo ertelemeli birleşik taslak karşılaştırıldı. İlk statik JS grafiği gzip ile 353.993 → 328.490 bayt oldu (25.503 bayt, %7,20 azalma). Giriş JS dosyası 512.965 → 422.273 bayt; ayrı stüdyo parçası 92.629 bayt (gzip 28.493 bayt) ve ilk statik grafikte yok. Ağ veya donanım süresi ölçülmedi.

Vite ve React sunucu akışında Sistem bölümü isteğe bağlı stüdyoyu yüklemez. Görüntü bölümü Türkçe bekleme durumuyla açılıp benzetilmiş panel kapatmasıyla durdurulunca geç çözülen modül o kapalı akışta çalışmaz. Uygulama bağlantısı kapatırken bekleyen yerel ses girdilerini temizler. Ayrı Türkçe incelemede geçerli üç koordinat yalnız bir önizleme üretir; eski revizyon yeniden işlenmez. ES-082 yerel proje ve gerçek GLB’yi otomatik olarak yeniden açar. Tarayıcıda canlı kapatma, mikrofon, kamera, GPU ve Windows kullanıcı kabulü bu sınamanın kapsamında değildir.
