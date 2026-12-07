# Türkçe projeden taşınmış ayrı GLB kopyası

Engineering Studio’da üç parçalı yerel test projesinin kutusu, incelenen
Türkçe komutla Y ekseninde 90° döndürülür. Proje geçmişi ayrı dosyada açılıp
dönüş geri alınır. ES-100 her iki durumda üretilen gerçek GLB’yi yerel dosya
önizlemesinden yeniden açar. Kullanıcı yalnız bir kutuyu seçer, Y ofsetini
−2,35 mm olarak önizler ve ayrı dosyayı açıkça indirir.

Bağımsız GLTFLoader ile yeniden açılan iki çıktı da 12 üçgenli tek kutu içerir.
Merkez 6,25 / 1 / 0 mm’den 6,25 / −1,35 / 0 mm’ye geçer. Kutunun sınır
noktaları yalnız Y’de 2,35 mm kayar. Dönmüş 20 × 14 × 30 mm ve geri alınmış
30 × 14 × 20 mm ölçüler korunur. Önizleme yazma yapmaz; değişmiş giriş,
eski seçim ve önceki dosya indirme başlatamaz. Kaynak baytları korunur.
Kamera akışı durduğunda eski hareketi bırakma ve ES-099 kapsamı aynen sınanır.

Bu yol yalnız desteklenen statik üçgen yerleşiminin kopyasını üretir. Kaynak
proje yazımı, malzeme/doku/animasyon koruma, çarpışma denetimi veya üretim
uygunluğu sağlamaz. Deneme üretim yordamlarını sentetik ortamda çalıştırır;
fiziksel Windows kamera, mikrofon, GPU veya Passkey doğrulaması değildir.
