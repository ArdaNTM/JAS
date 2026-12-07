# Astral HUD: Canlı paneli başka ekranda yeniden başlatma

Çalışan 3B sahne ve oyun panelleri fareyle kendi ekranlarında taşınabilir. Fare
başka bir ekrana geçerse panel, mevcut ekranın kullanılabilir alanında kalır.
Bu davranış klavyedeki ekran değiştirme sınırını fareye de uygular. Bilgi
panelleri daha önce olduğu gibi ekranlar arasında taşınabilir.

Electron ana süreç deneyinde 3B sahne ve oyun ayrı ayrı ekran sınırına
sürüklendi. Her biri aynı pencere ve panel kimliğinde kaldı; komşu ekrana
panel durumu gönderilmedi. Aynı deney normal bilgi panelinin iki ekran
arasında taşınabildiğini de doğrular. Fiziksel çoklu ekran ve GPU testi
yapılmadı. Ekran söküldüğünde mevcut kurtarma davranışı değişmez.
