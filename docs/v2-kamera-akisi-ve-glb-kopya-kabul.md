# Kamera akışının duraklamasında seçili GLB kopyası

Video öğesi oynuyor görünse bile kamera kaynağı duraklayabilir. Bu durumda elde kalmış sonucun ve henüz ekrana çizilmemiş bakış hareketinin artık etkisi yoktur. Aynı görüntü tekrar işlenmez; yeni karelerle yeni tutuş gerekir.

Sentetik kabul gerçek kamera döngüsü, tutuş hesabı ve GLB yerleşim seçimini birlikte çalıştırır. İlk kutu seçiliyken kamera kaynağı video öğesi bekleme olayı göndermeden kesilir. Hiçbir eski sonuç hareket veya indirme başlatmaz. Yeni karelerle tutuş tekrar çalışır, ancak yine yalnız açık düğme tıklaması dosya oluşturur. İki kopya ayrı yükleyici ile yeniden açılır; tek kutu, 12 üçgen, aynı (6,25 / 1 / 0 mm) başlangıç noktası ve dönüş/geri alma ölçüleri (20 × 14 × 30 / 30 × 14 × 20 mm) korunur. Kaynak baytlar değişmez.

Bu otomatik test gerçek Windows, kamera, GPU, kare hızı veya algılanan akıcılığı ölçmez.
