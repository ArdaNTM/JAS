# El takibi: kamera görüntüsü kesildiğinde yeniden başlama

El kontrolü açıkken görüntü beklemeye geçtiğinde (veya tarayıcı artık işlenebilir bir kare sunmadığında) takip seçimini ve bekleyen dönüşü bırakır. Görüntü geri gelse bile kesintiden önceki işçi sonucu sahneyi değiştiremez; halen görüntüde duran kare tekrar işlenmez. Yeni bir kamera karesiyle normal el algılama başlar. Aynı kesintide tekrar gelen kamera olayları tek kesinti sayılır. Kamera izni, önizleme ve fotoğraftan metin okuma değişmez.

Üretim örnekleme döngüsünde sentetik kamera ve işçiyle sınandı: işçi beklerken başlayan ve biten kesintiden sonra eski sonuç reddedildi, tutulan kare ikinci kez kopyalanmadı; yeni karenin 15 ms sentetik sonucu kabul edildi. Olay gelmeden hazır olmayan kaynak da aynı şekilde reddedildi. Bu değer gerçek kamera, ekran gecikmesi, Windows akıcılığı veya FPS ölçümü değildir.
