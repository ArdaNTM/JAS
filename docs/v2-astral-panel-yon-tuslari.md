# Astral HUD: panel konumunu yön tuşlarıyla ayarlama

- **Akış:** Bu ekrandaki açık panellerden birini seç ve «Seçilen panele git» ile başlığına odaklan. Başlık odaktayken yön tuşu, paneli yalnızca bulunduğu ekranın çalışma alanında bir adım (24 DIP) taşır. Ekranın sınırına gelindiğinde Türkçe durum iletisi duyurulur; odak değişmez.
- Başlık kısayolları yardımcı teknolojilere bildirilir ve Türkçe açıklanır. «Bu ekranda konumu değiştir» altındaki düğmeler kullanılmaya devam edilebilir. Esc, başlıktan yerel panel denetimlerine döner.
- Sadece etkin HUD'daki mevcut ve odaklı panel başlığı yön tuşunu kullanır. Değiştirici tuşlar, metin birleştirme ve başka bileşenlerden gelen tuşlar alınmaz. Tuşu basılı tutmak yeni adımlar üretmez; aynı panelde önceki işlem beklerken taşımalar kuyruğa eklenmez.
- Var olan Electron konum köprüsü panelin ekranını doğrular, aynı ekrana sınırlar ve etkin bir fare sürüklemesi sırasında adımı reddeder. Ekran okuma, kamera veya sistem izni açılmaz. Oyun ve 3B görünümün kendi tuşları değişmez.

**Otomatik kanıt:** Üretim HUD bileşeninin başlık işleyicileri, yapay ikinci ekran ve odakla dört yönü, sınıra gelmeyi, odak korumasını ve tek işlem sınırını kapsar. Electron ana süreç ve ön yükleme benzetimleri aynı konum köprüsünün gerçek işleyicilerinde 24 DIP adımı, çalışma alanı sınırını, yabancı ekran ve eşzamanlı sürükleme reddini sınar.

**Canlı kabul bekliyor:** Windows'ta ana ve ikinci ekranda klavyeyle yönlendirmeyi, farklı ekran ölçeklerinde fiziksel yerleşimi ve Ekran Okuyucusu'nun Türkçe açıklama/durum duyurusunu doğrula. Bu sonuçlar sentetik testlerin sonucu olarak işaretlenmedi.
