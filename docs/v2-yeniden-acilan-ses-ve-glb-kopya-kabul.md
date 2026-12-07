# Yeniden açılan yerel ses ve ayrı GLB kopyası

Bu birleşik taslak Türkçe 3B proje ve seçili konum kopyasına, yerel ses
oturumunun kapatma ve yeniden açma düzeltmelerini ekler. Görüntü sekmesindeki
yerel dosya ve indirme onayı ses yakalama kapsamından bağımsızdır.

Üretim React ses ve GLB yordamları sentetik cihazlarla birlikte sınandı.
Önceki PCM isteği beklerken yeni oturum aynı testte eski sürümde tek kare bile
gönderemiyordu. Düzeltmede yeni oturum kendi karesini gönderdi ve yalnız kendi
kapanış işaretinden gelen Türkçe metin incelemeye ulaştı. Eski sonuç uyandırma
veya gönderme yapmadı. İncelenen Türkçe ses metninde farklı bir mesafe söylenmesi
açık GLB kopya onayının yerini almadı; kullanıcı düğmeyi kullanana dek dosya
oluşmadı. İki çıktı bağımsız GLTFLoader ile yeniden açıldı. Her biri aynı
seçili kutunun −2,35 mm Y kopyasını ve dönüş/geri alma ölçülerini korudu.

Bu test gerçek mikrofon, Sherpa modeli, kamera ya da kullanıcı Windows’unda
akıcılık ölçümü değildir. Yerel GLB işlemi statik üçgen geometrisi içindir.
