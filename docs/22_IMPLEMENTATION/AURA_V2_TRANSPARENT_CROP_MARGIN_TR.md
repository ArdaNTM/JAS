# Yerel kırpmada saydam kenar payı

Saydam dış kenarlara göre seçim için istenen kenar payı 0–128 piksel girilebilir. Kaynağın tüm sıfırdan büyük alfa değerleri ve iç saydam boşlukları korunur. Pay her kenarda ancak kaynak sınırına kadar uzar; tuval boyutu veya kaynak pikseller değişmez. İstenen pay tüm görüntüyü kaplarsa mevcut seçim değiştirilmez. Saydam kenar payı yalnız yeni bir kırpma taslağı oluşturur; kopya ve PNG ancak ayrı “Kırpmayı önizle” işlemiyle o taslağı kullanır. Yeni kaynak veya ayarları sıfırlama, payı sıfıra döndürür.

Otomatik sınamada 7 × 6 çalışma kopyasının 1 piksel paylı seçimi 90° dönüşten sonra 4 × 5 çıkış verir; iç boşluk, 1/128/255 alfa değerleri ve kaynak RGBA aynen kalır. Canlı Windows dosya seçimi ve PNG kaydı ayrıca doğrulanmalıdır.
