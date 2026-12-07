# El ve fare arasında kısa kontrol devri

Fare sürüklemesi iki el takip örneklemesi arasında başlayıp bitebilir. Takip
bu arada duraklamayı görmese de yeni kontrol kimliğini tanır. Dönüşte
ekranda duran kareyi kullanmaz; el kontrolü bu kareden sonraki yeni görüntüyü
bekler. Önceden algılanmış tutuş, dönme ve seçim korunmaz. Pencere odağı geri
geldiğinde zaten kaydedilen kare sınırı ve kamera akışı kesintisi ayrı kalır.

Sentetik test gerçek kamera takip yordamını ve sahne giriş sahipliğini çalıştırdı.
Önceki sürüm sürükleme sırasında kalmış 1,1 saniye karesini algılayıcıya
veriyordu. Düzeltme yalnız 1,2 / 1,3 / 1,4 saniyedeki yeni kareleri verdi;
seçim üçüncü yeni karede başladı. Fiziksel Windows kamera, akıcılık ve
kullanıcı cihazı gecikmesi ölçülmedi.
