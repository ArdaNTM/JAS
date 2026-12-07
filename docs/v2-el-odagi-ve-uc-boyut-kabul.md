# 3B açılışı ve el takibi aynı adayda

3B sahne, yalnız açıldığında yüklenmeye devam eder. İlk küçük mavi ev açılışında kamera ve el takibi açılmaz. Kullanıcı kamerayı ve el takibini ayrıca başlattığında, odak kaybından önce işleme alınmış sonuç odağa dönüldükten sonra sahneye ulaşamaz. Kamera boyutu değiştiğinde veya görüntü saati geriye gittiğinde eski el noktaları kullanılmaz. Yeniden kontrol için yeni görüntü gerekir.

Kamera döngüsünün sentetik deneyinde, geciken sonuç beklerken pencere odağı geri geldi ve görüntü 640 × 480'den 800 × 600'e geçti. Sahnenin giriş belirteci değişmeden de eski sonuç uygulanmadı. Ekrandaki aynı kare yeniden kullanılmadı; yeni kare kontrolü geri getirdi. Zamanlama ve örnekleme hızı, yalnız sahnenin kabul ettiği sonucu başarılı saydı. Ayrı bir React sunucu akışında gerçek 3B bileşeni Türkçe yüklenme durumu ve mavi evle açıldı; kamera görüntüsü otomatik olarak oluşmadı. Kapatılan geç yüklenmiş örnek yeniden açılmadı.

Bu iki otomatik deney gerçek kamera, ekran kartı veya fiziksel Windows testi değildir. Kullanıcıyla sonraki kabulde mavi evi fareyle ve el hareketiyle karşılaştır; odak gidip geldiğinde el imleci ve dönüş yalnız yeni görüntüyle devam etmeli. Akıcılık, gecikme ve kare hızı ayrıca gözlenmelidir.
